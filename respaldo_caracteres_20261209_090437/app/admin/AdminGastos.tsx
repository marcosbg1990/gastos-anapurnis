'use client';

// ============================================================
// SECCIÃ“N 1. IMPORTACIONES, TIPOS Y CONSTANTES
// Vista unificada: oficiales y manuales pendientes. No modifica Carpetas.
// ============================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';

type Gasto = {
id: number; Fecha: string | null; Importe: number | null;
Categoria: string | null; Subcategoria: string | null;
Descripcion: string | null; Usuario: string | null;
};
type Oficial = {
id: number; gasto_manual_id: number | null; fecha_valor: string | null; importe: number | null;
categoria: string | null; subcategoria: string | null; descripcion: string | null;
};
type Movimiento = Gasto & { oficiales: Oficial[]; fechaVisible: string; origen: 'oficial' | 'manual'; oficialId: number | null; manualId: number | null; clave: string };
type Categoria = { categoria: string; orden: number | null };
type Subcategoria = { categoria: string; subcategoria: string; orden: number | null };
type Formulario = {
id: number | null; fecha: string; importe: string; tipo: 'Gasto' | 'Ingreso';
categoria: string; subcategoria: string; descripcion: string;
usuario: 'Ana' | 'Marcos' | 'Auto'; vinculado: boolean; origen: 'oficial' | 'manual'; oficialId: number | null;
};
type Orden = 'fecha' | 'importe' | 'categoria' | 'subcategoria' | 'usuario';
const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio',
'Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const TAMANO = 500;

// ============================================================
// SECCIÃ“N 2. FUNCIONES DE FECHA, IMPORTE Y FORMATO
// No convertir fechas SQL a UTC: evita desplazamientos de dÃ­a.
// ============================================================
function fechaHoy() {
const d = new Date();
return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function fechaValida(s: string) {
if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
const [y,m,d] = s.split('-').map(Number);
const f = new Date(y,m-1,d);
return f.getFullYear() === y && f.getMonth() === m-1 && f.getDate() === d;
}
function fechaES(s: string) {
if (!fechaValida(s)) return s || 'Sin fecha';
const [y,m,d] = s.split('-'); return `${d}/${m}/${y}`;
}
function euros(n: number) {
return n.toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2}) + ' â‚¬';
}
function numeroImporte(s: string, permiteNegativo = false): number | null {
const t = s.trim().replace(',','.');
if (!(permiteNegativo ? /^-?\d+(\.\d{1,2})?$/ : /^\d+(\.\d{1,2})?$/).test(t)) return null;
const n = Number(t); return Number.isFinite(n) ? n : null;
}
function formularioNuevo(): Formulario {
return { id:null, fecha:fechaHoy(), importe:'', tipo:'Gasto',
  categoria:'', subcategoria:'', descripcion:'', usuario:'Marcos', vinculado:false, origen:'manual', oficialId:null };
}

export default function AdminGastos() {
// ============================================================
// SECCIÃ“N 3. ESTADOS DE DATOS, FILTROS Y FORMULARIO
// ============================================================
const [movimientos,setMovimientos] = useState<Movimiento[]>([]);
const [categoriasBD,setCategoriasBD] = useState<Categoria[]>([]);
const [subcategoriasBD,setSubcategoriasBD] = useState<Subcategoria[]>([]);
const [anio,setAnio] = useState(new Date().getFullYear());
const [mes,setMes] = useState(String(new Date().getMonth()+1));
const [categoria,setCategoria] = useState('TODAS');
const [subcategoria,setSubcategoria] = useState('TODAS');
const [usuario,setUsuario] = useState('TODOS');
const [busqueda,setBusqueda] = useState('');
const [orden,setOrden] = useState<Orden>('fecha');
const [ascendente,setAscendente] = useState(false);
const [formulario,setFormulario] = useState<Formulario | null>(null);
const [cargando,setCargando] = useState(true);
const [catalogoOK,setCatalogoOK] = useState(false);
const [ocupado,setOcupado] = useState(false);
const [error,setError] = useState('');
const [errorFormulario,setErrorFormulario] = useState('');
const [mensaje,setMensaje] = useState('');
const bloqueo = useRef(false);

// ============================================================
// SECCIÃ“N 4. CATÃƒÂLOGOS ACTIVOS DESDE SUPABASE
// Se utilizan las tablas actuales, no listas antiguas fijas.
// ============================================================
useEffect(() => {
  let vigente = true;
  async function cargar() {
    const [cats,subs] = await Promise.all([
      supabase.from('categorias_carpetas').select('categoria,orden').eq('activa',true).order('orden'),
      supabase.from('subcategorias_carpetas').select('categoria,subcategoria,orden').eq('activa',true).order('orden')
    ]);
    if (!vigente) return;
    if (cats.error || subs.error) {
      setCatalogoOK(false); setError('No se ha podido cargar el catÃ¡logo de categorÃ­as.');
    } else {
      setCategoriasBD(cats.data ?? []); setSubcategoriasBD(subs.data ?? []);
      setCatalogoOK(true);
    }
  }
  void cargar();
  return () => { vigente = false; };
},[]);

// ============================================================
// SECCIÃ“N 5. CARGA COMPLETA DE GASTOS Y VÃNCULOS OFICIALES
// PaginaciÃ³n para no perder registros por el lÃ­mite de Supabase.
// Si falla una tabla, se bloquea la ediciÃ³n para no falsear vÃ­nculos.
// ============================================================
const cargarMovimientos = useCallback(async () => {
  setCargando(true); setError(''); setMovimientos([]);
  async function leerTodo<T>(tabla: 'gastos' | 'gastos_oficiales', columnas: string): Promise<T[]> {
    const acumulado: T[] = [];
    for (let inicio=0;;inicio+=TAMANO) {
      const {data,error:fallo} = await supabase.from(tabla)
        .select(columnas).order('id',{ascending:true}).range(inicio,inicio+TAMANO-1);
      if (fallo) throw fallo;
      const lote = (data ?? []) as unknown as T[];
      acumulado.push(...lote);
      if (lote.length < TAMANO) break;
    }
    return acumulado;
  }
  try {
    const [gastos,oficiales] = await Promise.all([
      leerTodo<Gasto>('gastos','id,Fecha,Importe,Categoria,Subcategoria,Descripcion,Usuario'),
      leerTodo<Oficial>('gastos_oficiales','id,gasto_manual_id,fecha_valor,importe,categoria,subcategoria,descripcion')
    ]);
            // Una fila por cada oficial. Los manuales vinculados no se repiten.
        const manualPorId = new Map(gastos.map(g => [g.id, g]));
        const vinculados = new Set(oficiales.filter(o => o.gasto_manual_id != null).map(o => Number(o.gasto_manual_id)));
        const filasOficiales: Movimiento[] = oficiales.map(o => {
          const manual = o.gasto_manual_id == null ? null : manualPorId.get(o.gasto_manual_id) ?? null;
          return {
            id:o.id, Fecha:o.fecha_valor, Importe:o.importe, Categoria:o.categoria,
            Subcategoria:o.subcategoria, Descripcion:o.descripcion, Usuario:manual?.Usuario ?? 'Auto',
            oficiales:[o], fechaVisible:o.fecha_valor ?? '', origen:'oficial',
            oficialId:o.id, manualId:o.gasto_manual_id, clave:`oficial-${o.id}`
          };
        });
        const filasManuales: Movimiento[] = gastos.filter(g => !vinculados.has(g.id)).map(g => ({
          ...g, oficiales:[], fechaVisible:g.Fecha ?? '', origen:'manual',
          oficialId:null, manualId:g.id, clave:`manual-${g.id}`
        }));
        setMovimientos([...filasOficiales,...filasManuales]);
  } catch (e) {
    console.error(e); setMovimientos([]);
    setError('Error leyendo gastos y vÃ­nculos bancarios. No se muestran datos parciales.');
  } finally { setCargando(false); }
},[]);
useEffect(() => { void cargarMovimientos(); },[cargarMovimientos]);

// ============================================================
// SECCIÃ“N 6. FILTROS, ORDENACIÃ“N Y RESUMEN
// Totales de oficiales y manuales pendientes, sin duplicar vinculados.
// Gastos netos = -suma de categorÃ­as distintas de INGRESO.
// Las devoluciones positivas reducen el gasto neto.
// ============================================================
const opcionesAnios = useMemo(() => [...new Set([anio,new Date().getFullYear(),
  ...movimientos.map(m => Number(m.fechaVisible.slice(0,4))).filter(n => n>=1900 && n<=9999)])]
  .sort((a,b)=>b-a),[anio,movimientos]);
const opcionesCategorias = useMemo(() => [...new Set([
  ...categoriasBD.map(c=>c.categoria),
  ...movimientos.map(m=>m.Categoria).filter((s):s is string=>!!s)
])].sort((a,b)=>a.localeCompare(b,'es')),[categoriasBD,movimientos]);
const opcionesSubcategorias = useMemo(() => [...new Set([
  ...subcategoriasBD.filter(s=>categoria==='TODAS'||s.categoria===categoria).map(s=>s.subcategoria),
  ...movimientos.filter(m=>categoria==='TODAS'||m.Categoria===categoria)
    .map(m=>m.Subcategoria).filter((s):s is string=>!!s)
])].sort((a,b)=>a.localeCompare(b,'es')),[subcategoriasBD,movimientos,categoria]);
const visibles = useMemo(() => movimientos.filter(m => {
  if (!fechaValida(m.fechaVisible)) return false;
  const [y,mm] = m.fechaVisible.split('-').map(Number);
  const texto = `${m.id} ${m.Descripcion ?? ''}`.toLocaleLowerCase('es');
  return y===anio && (mes==='TODOS'||mm===Number(mes)) &&
    (categoria==='TODAS'||m.Categoria===categoria) &&
    (subcategoria==='TODAS'||m.Subcategoria===subcategoria) &&
    (usuario==='TODOS'||m.Usuario===usuario) &&
    texto.includes(busqueda.trim().toLocaleLowerCase('es'));
}).sort((a,b) => {
  let cmp=0;
  if (orden==='importe') cmp=Math.abs(Number(a.Importe??0))-Math.abs(Number(b.Importe??0));
  if (orden==='fecha') cmp=a.fechaVisible.localeCompare(b.fechaVisible);
  if (orden==='categoria') cmp=(a.Categoria??'').localeCompare(b.Categoria??'','es');
  if (orden==='subcategoria') cmp=(a.Subcategoria??'').localeCompare(b.Subcategoria??'','es');
  if (orden==='usuario') cmp=(a.Usuario??'').localeCompare(b.Usuario??'','es');
  return (ascendente ? cmp : -cmp) || b.id-a.id;
}),[movimientos,anio,mes,categoria,subcategoria,usuario,busqueda,orden,ascendente]);
const resumen = useMemo(() => visibles.reduce((r,m) => {
  const n=Number(m.Importe??0);
  if (m.Categoria==='INGRESO') r.ingresos+=n;
  else r.gastos-=n;
  return r;
},{ingresos:0,gastos:0}),[visibles]);
function ordenarPor(c:Orden) {
  if (orden===c) setAscendente(!ascendente);
  else {setOrden(c);setAscendente(c==='categoria'||c==='subcategoria'||c==='usuario');}
}

// ============================================================
// SECCIÃ“N 7. ABRIR CREACIÃ“N O EDICIÃ“N
// Marcos es el usuario predeterminado SOLO al crear.
// ============================================================
function abrirNuevo() {
  setErrorFormulario(''); setMensaje(''); setFormulario(formularioNuevo());
}
function abrirEdicion(m:Movimiento) {
  setError(''); setErrorFormulario(''); setMensaje('');
  if (m.oficiales.length>1) {
    setError('Hay varios oficiales vinculados. EdiciÃ³n bloqueada por seguridad.'); return;
  }
  setFormulario({id:m.id,fecha:m.fechaVisible,importe:String(m.Importe??''),
    tipo:Number(m.Importe??0)>=0?'Ingreso':'Gasto',
    categoria:m.Categoria??'',subcategoria:m.Subcategoria??'',
    descripcion:m.Descripcion??'',usuario:m.Usuario==='Ana'?'Ana':m.Usuario==='Auto'?'Auto':'Marcos',
    vinculado:m.origen==='oficial', origen:m.origen, oficialId:m.oficialId});
}

// ============================================================
// SECCIÃ“N 8. VALIDACIÃ“N Y CREACIÃ“N DE NUEVO MOVIMIENTO
// Guardar SOLO en gastos. No tocar gastos_oficiales ni carpetas.
// ============================================================
async function validarCatalogo(f:Formulario) {
  if (!fechaValida(f.fecha)) throw new Error('Fecha no vÃ¡lida.');
  if (!catalogoOK || !categoriasBD.some(c=>c.categoria===f.categoria))
    throw new Error('Selecciona una categorÃ­a activa.');
  if (!subcategoriasBD.some(s=>s.categoria===f.categoria&&s.subcategoria===f.subcategoria))
    throw new Error('Selecciona una subcategorÃ­a activa.');
  const [cat,sub]=await Promise.all([
    supabase.from('categorias_carpetas').select('categoria').eq('categoria',f.categoria).eq('activa',true).maybeSingle(),
    supabase.from('subcategorias_carpetas').select('subcategoria').eq('categoria',f.categoria)
      .eq('subcategoria',f.subcategoria).eq('activa',true).maybeSingle()
  ]);
  if (cat.error||sub.error||!cat.data||!sub.data)
    throw new Error('CategorÃ­a o subcategorÃ­a no vÃ¡lida en Supabase.');
}
async function guardarNuevo(f:Formulario) {
  const n=numeroImporte(f.importe);
  if (n===null||n<=0) throw new Error('Introduce un importe positivo con hasta dos decimales.');
  if (f.usuario!=='Ana'&&f.usuario!=='Marcos') throw new Error('Selecciona un usuario vÃ¡lido.');
  if (f.tipo==='Ingreso' && f.categoria!=='INGRESO') throw new Error('Para un ingreso selecciona la categorÃ­a INGRESO.');
  if (f.tipo==='Gasto' && f.categoria==='INGRESO') throw new Error('Para un gasto selecciona una categorÃ­a distinta de INGRESO.');
  await validarCatalogo(f);
  const {data,error:fallo}=await supabase.from('gastos').insert({
    Fecha:f.fecha, Importe:f.tipo==='Ingreso'?n:-n,
    Categoria:f.categoria,Subcategoria:f.subcategoria,
    Descripcion:f.descripcion.trim(),Usuario:f.usuario
  }).select('id');
  if (fallo||data?.length!==1) throw new Error('No se ha podido crear el movimiento. Comprueba Supabase antes de reintentar.');
}

// ============================================================
// SECCIÃ“N 9. EDICIÃ“N CON PROTECCIÃ“N DE VÃNCULOS
// Igual que en MOVIMIENTOS mÃ³vil: si estÃ¡ vinculado, no cambiar
// importe; actualizar clasificaciÃ³n y fecha de valor en ambas tablas.
// Las dos escrituras NO son atÃ³micas; se intenta revertir la primera
// si falla la segunda. Para atomicidad real se necesita una RPC SQL.
// ============================================================
async function guardarEdicion(f:Formulario) {
  if (f.id===null) return;
  await validarCatalogo(f);
  const {data:manual,error:eManual}=await supabase.from('gastos')
    .select('id,Importe,Usuario').eq('id',f.id).single();
  if (eManual||!manual) throw new Error('No se pudo verificar el movimiento manual.');
  const {data:relacionados,error:eRel}=await supabase.from('gastos_oficiales')
    .select('id,gasto_manual_id,fecha_valor,importe,categoria,subcategoria,descripcion')
    .eq('gasto_manual_id',f.id);
  if (eRel||!relacionados) throw new Error('No se pudo verificar la vinculaciÃ³n bancaria.');
  if (relacionados.length>1) throw new Error('Hay varios oficiales vinculados. No se edita.');
  const vinculado=relacionados.length===1;
  if (vinculado!==f.vinculado) throw new Error('La vinculaciÃ³n ha cambiado. Recarga.');
  const n=numeroImporte(f.importe,true);
  if (!vinculado && n===null) throw new Error('Importe invÃ¡lido (mÃ¡ximo dos decimales).');
  if (vinculado && String(manual.Importe)!==String(f.importe) && Number(manual.Importe)!==Number(f.importe))
    throw new Error('No puedes modificar el importe de un gasto vinculado.');
  const datosManual: Record<string,string|number>={
    Fecha:f.fecha,Categoria:f.categoria,Subcategoria:f.subcategoria,
    Descripcion:f.descripcion.trim()
  };
  if (!vinculado) {
    datosManual.Importe=n!;
    datosManual.Usuario=f.usuario;
    const {data,error:fallo}=await supabase.from('gastos').update(datosManual)
      .eq('id',f.id).select('id');
    if (fallo||data?.length!==1) throw new Error('No se pudo actualizar el gasto.');
    return;
  }
  if (manual.Usuario!==f.usuario) throw new Error('No se cambia el usuario de un movimiento vinculado.');
  const original=relacionados[0] as Oficial;
  const {data:oficialActualizado,error:eOf}=await supabase.from('gastos_oficiales').update({
    fecha_valor:f.fecha,categoria:f.categoria,subcategoria:f.subcategoria,descripcion:f.descripcion.trim()
  }).eq('id',original.id).eq('gasto_manual_id',f.id).select('id');
  if (eOf||oficialActualizado?.length!==1) throw new Error('No se pudo actualizar el oficial.');
  const {data:manualActualizado,error:eGuardado}=await supabase.from('gastos')
    .update(datosManual).eq('id',f.id).select('id');
  if (eGuardado||manualActualizado?.length!==1) {
    const {data:revertido,error:eRevertir}=await supabase.from('gastos_oficiales').update({
      fecha_valor:original.fecha_valor,categoria:original.categoria,
      subcategoria:original.subcategoria,descripcion:original.descripcion
    }).eq('id',original.id).select('id');
    if (eRevertir||revertido?.length!==1)
      throw new Error('ERROR GRAVE: no se pudo revertir el oficial. Revisa ambas tablas en Supabase.');
    throw new Error('FallÃ³ el guardado manual; se revirtiÃ³ el oficial.');
  }
}

// ============================================================
    // ============================================================
    // SECCIÃ“N 9.1. EDICIÃ“N DE MOVIMIENTOS OFICIALES
    // Importe bancario inmutable. Si existe manual vinculado, se
    // sincronizan fecha y clasificaciÃ³n, con intento de reversiÃ³n.
    // ============================================================
    async function guardarOficial(f:Formulario) {
      if (f.oficialId === null) throw new Error('Falta identificador oficial.');
      await validarCatalogo(f);
      const {data:o,error:eo} = await supabase.from('gastos_oficiales')
        .select('id,gasto_manual_id,fecha_valor,importe,categoria,subcategoria,descripcion')
        .eq('id',f.oficialId).single();
      if (eo || !o) throw new Error('No se encontrÃ³ el movimiento oficial.');
      if (Number(o.importe) !== Number(f.importe)) throw new Error('El importe bancario no se puede modificar.');
      const anterior = {fecha_valor:o.fecha_valor,categoria:o.categoria,subcategoria:o.subcategoria,descripcion:o.descripcion};
      const nuevo = {fecha_valor:f.fecha,categoria:f.categoria,subcategoria:f.subcategoria,descripcion:f.descripcion.trim()};
      const {data:actualizado,error:fallo} = await supabase.from('gastos_oficiales')
        .update(nuevo).eq('id',o.id).select('id');
      if (fallo || actualizado?.length!==1) throw new Error('No se pudo actualizar el oficial.');
      if (o.gasto_manual_id != null) {
        const {data:manual,error:em} = await supabase.from('gastos')
          .select('id,Fecha,Categoria,Subcategoria,Descripcion').eq('id',o.gasto_manual_id).single();
        if (em || !manual) {
          const {data:rev,error:er} = await supabase.from('gastos_oficiales').update(anterior).eq('id',o.id).select('id');
          if (er || rev?.length!==1) throw new Error('ERROR GRAVE: revisar oficial y manual en Supabase.');
          throw new Error('No se encontrÃ³ el manual vinculado; se revirtiÃ³ el oficial.');
        }
        const {data:guardado,error:eg} = await supabase.from('gastos').update({
          Fecha:f.fecha,Categoria:f.categoria,Subcategoria:f.subcategoria,Descripcion:f.descripcion.trim()
        }).eq('id',manual.id).select('id');
        if (eg || guardado?.length!==1) {
          const {data:rev,error:er} = await supabase.from('gastos_oficiales').update(anterior).eq('id',o.id).select('id');
          if (er || rev?.length!==1) throw new Error('ERROR GRAVE: revisar ambas tablas en Supabase.');
          throw new Error('FallÃ³ la sincronizaciÃ³n manual; se revirtiÃ³ el oficial.');
        }
      }
    }
// SECCIÃ“N 10. GUARDADO GENERAL Y ELIMINACIÃ“N SEGURA
// Se bloquean dobles pulsaciones y se comprueban resultados.
// ============================================================
async function guardarFormulario() {
  if (!formulario||bloqueo.current) return;
  bloqueo.current=true;setOcupado(true);setErrorFormulario('');setMensaje('');
  try {
    if (formulario.id===null) await guardarNuevo(formulario);
    else if (formulario.origen==='oficial') await guardarOficial(formulario);
    else await guardarEdicion(formulario);
    const nuevo=formulario.id===null;
    setFormulario(null);
    await cargarMovimientos();
    setMensaje(nuevo?'Movimiento creado correctamente.':'Movimiento actualizado correctamente.');
  } catch(e) {
    setErrorFormulario(e instanceof Error?e.message:'Error al guardar.');
  } finally {bloqueo.current=false;setOcupado(false);}
}
async function eliminar(m:Movimiento) {
  if (bloqueo.current||m.origen==='oficial') return;
  if (!window.confirm('Â¿Eliminar definitivamente este movimiento?')) return;
  bloqueo.current=true;setOcupado(true);setError('');setMensaje('');
  try {
    const {data:rel,error:eRel}=await supabase.from('gastos_oficiales')
      .select('id').eq('gasto_manual_id',m.id).limit(1);
    if (eRel||!rel) throw new Error('No se pudo comprobar la vinculaciÃ³n.');
    if (rel.length) throw new Error('No se puede eliminar un gasto vinculado al banco.');
    const {data,error:eBorrar}=await supabase.from('gastos').delete().eq('id',m.id).select('id');
    if (eBorrar||data?.length!==1) throw new Error('No se pudo eliminar el movimiento.');
    await cargarMovimientos();setMensaje('Movimiento eliminado.');
  } catch(e) {setError(e instanceof Error?e.message:'Error al eliminar.');}
  finally {bloqueo.current=false;setOcupado(false);}
}

// ============================================================
// SECCIÃ“N 11. CABECERA, FILTROS Y RESUMEN PARA PC
// ============================================================
return (
  <main style={{width:'100%',minWidth:0,color:'#0f172a'}}>
    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap',marginBottom:18}}>
      <div><h1 style={{fontSize:26,fontWeight:750,margin:0}}>Gestión de Gastos</h1>
        <p style={{color:'#64748b',fontSize:13,margin:'5px 0'}}>Todos los movimientos oficiales y los manuales pendientes, sin duplicar vinculados.</p></div>
      <button type="button" onClick={abrirNuevo} disabled={ocupado||!catalogoOK||cargando||!!error}
        style={{...boton,background:'#2563eb'}}>+ NUEVO GASTO</button>
    </div>
    <section style={panel}>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(145px,1fr))',gap:10}}>
        <label style={etiqueta}>AÃ±o<select value={anio} onChange={e=>setAnio(Number(e.target.value))} style={campo}>
          {opcionesAnios.map(a=><option key={a} value={a}>{a}</option>)}
        </select></label>
        <label style={etiqueta}>Mes<select value={mes} onChange={e=>setMes(e.target.value)} style={campo}>
          <option value="TODOS">Todos</option>{MESES.map((m,i)=><option key={m} value={String(i+1)}>{m}</option>)}
        </select></label>
        <label style={etiqueta}>CategorÃ­a<select value={categoria} onChange={e=>{setCategoria(e.target.value);setSubcategoria('TODAS');}} style={campo}>
          <option value="TODAS">Todas</option>{opcionesCategorias.map(c=><option key={c}>{c}</option>)}
        </select></label>
        <label style={etiqueta}>SubcategorÃ­a<select value={subcategoria} onChange={e=>setSubcategoria(e.target.value)} style={campo}>
          <option value="TODAS">Todas</option>{opcionesSubcategorias.map(s=><option key={s}>{s}</option>)}
        </select></label>
        <label style={etiqueta}>Usuario<select value={usuario} onChange={e=>setUsuario(e.target.value)} style={campo}>
          <option value="TODOS">Todos</option><option>Ana</option><option>Marcos</option><option>Auto</option>
        </select></label>
        <label style={etiqueta}>Buscar descripciÃ³n / ID<input value={busqueda} onChange={e=>setBusqueda(e.target.value)} placeholder="Buscar..." style={campo}/></label>
      </div>
      <div style={{display:'flex',gap:12,flexWrap:'wrap',marginTop:12,alignItems:'center'}}>
        <label style={{...etiqueta,minWidth:180}}>Ordenar por<select value={orden} onChange={e=>ordenarPor(e.target.value as Orden)} style={campo}>
          <option value="fecha">Fecha</option><option value="importe">Importe</option><option value="categoria">CategorÃ­a</option>
          <option value="subcategoria">SubcategorÃ­a</option><option value="usuario">Usuario</option>
        </select></label>
        <button type="button" style={{...boton,background:'#475569'}} onClick={()=>setAscendente(!ascendente)}>
          {ascendente?'Ascendente':'Descendente'}
        </button>
        <span style={{fontSize:13,color:'#475569'}}><span style={{color:'#16a34a'}}>{'\u25CF'}</span> Vinculado al banco · <span style={{color:'#f59e0b'}}>{'\u25CF'}</span> Sin vincular</span>
      </div>
    </section>
    {error&&<p role="alert" style={alerta}>{error}</p>}
    {mensaje&&<p role="status" style={{...alerta,background:'#dcfce7',color:'#166534'}}>{mensaje}</p>}
    {cargando?<p role="status">Cargando movimientos...</p>:!error&&<>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(175px,1fr))',gap:12,marginBottom:16}}>
        <div style={{...panel,background:'#fee2e2',margin:0}}><small>Gastos netos visibles</small><strong style={{display:'block',fontSize:23,color:'#991b1b'}}>{euros(resumen.gastos)}</strong></div>
        <div style={{...panel,background:'#dcfce7',margin:0}}><small>Ingresos netos visibles</small><strong style={{display:'block',fontSize:23,color:'#166534'}}>{euros(resumen.ingresos)}</strong></div>
        <div style={{...panel,background:'#dbeafe',margin:0}}><small>Balance visible</small><strong style={{display:'block',fontSize:23,color:'#1d4ed8'}}>{euros(resumen.ingresos-resumen.gastos)}</strong></div>
      </div>
      <p style={{fontSize:13,color:'#475569'}}>Registros filtrados: <strong>{visibles.length}</strong>. Totales con signo y devoluciones descontadas. No equivalen a saldos conciliados.</p>
      {/* ========================================================
          SECCIÃ“N 12. TABLA WEB DE MOVIMIENTOS Y ACCIONES
          ======================================================== */}
      <section style={{...panel,padding:0,overflowX:'auto'}}>
        <table style={{width:'100%',minWidth:920,borderCollapse:'collapse',fontSize:14}}>
          <thead><tr style={{background:'#e2e8f0'}}>
            <th style={th}><button type="button" onClick={()=>ordenarPor('fecha')}>Fecha {'\u2195'}</button></th>
            <th style={th}><button type="button" onClick={()=>ordenarPor('categoria')}>CategorÃ­a {'\u2195'}</button></th>
            <th style={th}><button type="button" onClick={()=>ordenarPor('subcategoria')}>SubcategorÃ­a {'\u2195'}</button></th>
            <th style={th}>DescripciÃ³n</th><th style={th}><button type="button" onClick={()=>ordenarPor('usuario')}>Usuario {'\u2195'}</button></th>
            <th style={{...th,textAlign:'right'}}><button type="button" onClick={()=>ordenarPor('importe')}>Importe {'\u2195'}</button></th>
            <th style={th}>Banco</th><th style={th}>Acciones</th>
          </tr></thead>
          <tbody>{visibles.map((m,i)=><tr key={m.clave} style={{background:i%2?'#f8fafc':'white',borderBottom:'1px solid #e2e8f0'}}>
            <td style={td}>{fechaES(m.fechaVisible)}</td><td style={td}>{m.Categoria??'Sin categorÃ­a'}</td>
            <td style={td}>{m.Subcategoria??'Sin subcategorÃ­a'}</td>
            <td style={{...td,maxWidth:320,overflowWrap:'anywhere'}}>{m.Descripcion??''}</td>
            <td style={td}>{m.Usuario??''}</td>
            <td style={{...td,textAlign:'right',whiteSpace:'nowrap',fontWeight:700,color:Number(m.Importe??0)>=0?'#15803d':'#b91c1c'}}>{euros(Number(m.Importe??0))}</td>
            <td style={td}><span title={m.origen==='manual'?'Manual pendiente':m.manualId!=null?'Oficial vinculado':'Oficial sin manual'} style={{display:'inline-block',width:12,height:12,borderRadius:'50%',backgroundColor:m.origen==='manual'?'#f59e0b':m.manualId!=null?'#16a34a':'#2563eb'}} /></td>
            <td style={{...td,whiteSpace:'nowrap'}}>
              <button type="button" title="Editar" aria-label={`Editar ${m.id}`} disabled={ocupado} onClick={()=>abrirEdicion(m)} style={icono}>{'\u270F\uFE0F'}</button>
              <button type="button" title={m.origen==='oficial'?'Movimiento oficial: no se puede borrar':'Eliminar'} aria-label={`Eliminar ${m.id}`}
                disabled={ocupado||m.oficiales.length>0} onClick={()=>void eliminar(m)} style={{...icono,opacity:m.origen==='oficial'?0.3:1}}>{'\uD83D\uDDD1\uFE0F'}</button>
            </td>
          </tr>)}</tbody>
        </table>
        {visibles.length===0&&<p style={{padding:16}}>No hay movimientos con estos filtros.</p>}
      </section>
    </>}
    {/* ========================================================
        SECCIÃ“N 13. MODAL COMPARTIDO PARA CREAR Y EDITAR
        Usuario Marcos por defecto solo en creaciÃ³n.
        ======================================================== */}
    {formulario&&<div style={fondoModal}>
      <section role="dialog" aria-modal="true" aria-label={formulario.id===null?'Nuevo gasto':'Editar movimiento'} style={modal}>
        <h2 style={{margin:'0 0 12px',fontSize:21}}>{formulario.id===null?'+ Nuevo movimiento':'Editar movimiento'}</h2>
        <p style={{fontSize:13,color:'#475569'}}>{formulario.vinculado
          ? 'Vinculado al banco: importe y usuario bloqueados; se actualizará también la clasificación oficial.'
          : 'Apunte manual: no se crea ningún movimiento bancario.'}</p>
        <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(190px,1fr))',gap:10}}>
          <label style={etiqueta}>Fecha<input type="date" value={formulario.fecha} disabled={ocupado}
            onChange={e=>setFormulario({...formulario,fecha:e.target.value})} style={campo}/></label>
          {formulario.id===null&&<label style={etiqueta}>Tipo<select value={formulario.tipo} disabled={ocupado}
            onChange={e=>setFormulario({...formulario,tipo:e.target.value as 'Gasto'|'Ingreso'})} style={campo}>
            <option>Gasto</option><option>Ingreso</option></select></label>}
          <label style={etiqueta}>Importe (â‚¬){formulario.id===null?' (positivo)':''}<input type="text" inputMode="decimal" value={formulario.importe}
            disabled={ocupado||formulario.vinculado} onChange={e=>setFormulario({...formulario,importe:e.target.value})} style={campo}/></label>
          <label style={etiqueta}>Usuario<select value={formulario.usuario} disabled={ocupado||formulario.vinculado}
            onChange={e=>setFormulario({...formulario,usuario:e.target.value as 'Ana'|'Marcos'|'Auto'})} style={campo}>
            <option>Marcos</option><option>Ana</option>{formulario.id!==null&&<option>Auto</option>}</select></label>
          <label style={etiqueta}>CategorÃ­a<select value={formulario.categoria} disabled={ocupado}
            onChange={e=>setFormulario({...formulario,categoria:e.target.value,subcategoria:''})} style={campo}>
            <option value="">Selecciona categorÃ­a</option>{categoriasBD.map(c=><option key={c.categoria}>{c.categoria}</option>)}
          </select></label>
          <label style={etiqueta}>SubcategorÃ­a<select value={formulario.subcategoria} disabled={ocupado||!formulario.categoria}
            onChange={e=>setFormulario({...formulario,subcategoria:e.target.value})} style={campo}>
            <option value="">Selecciona subcategorÃ­a</option>{subcategoriasBD.filter(s=>s.categoria===formulario.categoria)
              .map(s=><option key={`${s.categoria}-${s.subcategoria}`}>{s.subcategoria}</option>)}
          </select></label>
        </div>
        <label style={{...etiqueta,marginTop:10}}>DescripciÃ³n<textarea rows={3} value={formulario.descripcion} disabled={ocupado}
          onChange={e=>setFormulario({...formulario,descripcion:e.target.value})} style={{...campo,resize:'vertical'}}/></label>
        {errorFormulario&&<p role="alert" style={alerta}>{errorFormulario}</p>}
        <div style={{display:'flex',gap:10,marginTop:15,justifyContent:'flex-end'}}>
          <button type="button" disabled={ocupado} onClick={()=>{setFormulario(null);setErrorFormulario('');}} style={{...boton,background:'#64748b'}}>Cancelar</button>
          <button type="button" disabled={ocupado||!catalogoOK} onClick={()=>void guardarFormulario()} style={{...boton,background:'#2563eb'}}>
            {ocupado?'Guardando...':'Guardar'}</button>
        </div>
      </section>
    </div>}
  </main>
);
}

// ============================================================
// SECCIÃ“N 14. ESTILOS REUTILIZABLES
// ============================================================
const panel = {background:'white',padding:16,borderRadius:14,marginBottom:16,boxShadow:'0 2px 8px rgba(0,0,0,.06)'} as const;
const etiqueta = {display:'block',fontSize:13,fontWeight:600,color:'#334155'} as const;
const campo = {display:'block',width:'100%',boxSizing:'border-box',marginTop:5,minHeight:40,
border:'1px solid #cbd5e1',borderRadius:9,padding:'8px 10px',background:'#f8fafc',color:'#0f172a',fontSize:14} as const;
const boton = {border:0,borderRadius:9,padding:'11px 16px',color:'white',fontWeight:700,cursor:'pointer'} as const;
const th = {padding:'12px 10px',textAlign:'left',fontWeight:700,whiteSpace:'nowrap'} as const;
const td = {padding:'11px 10px',verticalAlign:'middle'} as const;
const icono = {border:0,background:'transparent',cursor:'pointer',fontSize:17,padding:5} as const;
const alerta = {background:'#fee2e2',color:'#991b1b',padding:12,borderRadius:9} as const;
const fondoModal = {position:'fixed',inset:0,zIndex:9999,background:'rgba(0,0,0,.55)',
display:'flex',alignItems:'center',justifyContent:'center',padding:14} as const;
const modal = {width:'100%',maxWidth:650,maxHeight:'90vh',overflowY:'auto',boxSizing:'border-box',
background:'white',borderRadius:16,padding:22,boxShadow:'0 12px 40px rgba(0,0,0,.2)'} as const;
