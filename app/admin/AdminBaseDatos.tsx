'use client';
// ============================================================
// SECCIÓN 1. IMPORTACIONES Y ESQUEMA REAL DE SUPABASE
// ============================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabase';

type Valor = string | number | boolean | null;
type Fila = Record<string, Valor>;
type Tabla = 'carpetas' | 'categorias_carpetas' | 'subcategorias_carpetas' | 'gastos' | 'gastos_oficiales' | 'conceptos_recurrentes';
type Config = { nombre: Tabla; columnas: string[]; clave: string; editables: string[]; crear?: boolean; borrar?: boolean };
const TABLAS: Config[] = [
  { nombre: 'carpetas', clave: 'id', columnas: ['id','anio','mes','categoria','in_amount','out_amount','cash','created_at'], editables: ['in_amount'] },
  { nombre: 'categorias_carpetas', clave: 'catesoria', columnas: ['categoria','orden','activa'], editables: [] },
  { nombre: 'subcategorias_carpetas', clave: 'id', columnas: ['id','categoria','subcategoria','orden','activa'], editables: ['categoria','subcategoria','activa'], crear: true, borrar: true },
  { nombre: 'gastos', clave: 'id', columnas: ['id','created_at','Fecha','Importe','Categoria','Subcategoria','Descripcion','Usuario'], editables: ['Fecha','Importe','Categoria','Subcategoria','Descripcion','Usuario'] },
  { nombre: 'gastos_oficiales', clave: 'id', columnas: ['id','created_at','fecha_operacion','fecha_valor','concepto','descripcion_banco','referencia','importe','saldo_banco','categoria','subcategoria','descripcion','gasto_manual_id','identificador_bancario','estado_revision'], editables: ['fecha_valor','categoria','subcategoria','descripcion','estado_revision'] },
  { nombre: 'conceptos_recurrentes', clave: 'id', columnas: ['id','created_at','patron','categoria','subcategoria','descripcion','activa','prioridad'], editables: ['patron','categoria','subcategoria','descripcion','activa','prioridad'], crear: true },
];
const LOTE = 500;
const POR_PAGINA = 40;

// ============================================================
// SECCIÓN 2. FUNCIONES DE VALIDACIÓN Y EXPORTACIÓN
// ============================================================
function texto(v: Valor | undefined) { return v == null ? '' : String(v); }
function fechaValida(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y,m,d] = s.split('-').map(Number);
  const f = new Date(y,m-1,d);
  return f.getFullYear()===y && f.getMonth()===m-1 && f.getDate()===d;
}
function numero(s: Valor, entero = false) {
  const v = texto(s).trim().replace(',','.');
  if (!/^-?\d+(?:\.\d+)?$/.test(v)) throw new Error('Número no válido.');
  const n = Number(v);
  if (!Number.isFinite(n) || (entero && !Number.isInteger(n))) throw new Error('Número no válido.');
  return n;
}
async function leerCompleto(tabla: Tabla, clave: string): Promise<Fila[]> {
  const filas: Fila[] = [];
  for (let inicio=0;;inicio+=LOTE) {
    const { data, error } = await supabase.from(tabla).select('*').order(clave,{ascending:true}).range(inicio,inicio+LOTE-1);
    if (error) throw error;
    const lote = (data ?? []) as Fila[];
    filas.push(...lote);
    if (lote.length < LOTE) break;
  }
  return filas;
}

export default function AdminBaseDatos() {
  // ============================================================
  // SECCIÓN 3. ESTADOS Y CARGA DE TABLAS/CATÁLOGOS
  // ============================================================
  const [tabla,setTabla] = useState<Tabla>('gastos');
  const [filas,setFilas] = useState<Fila[]>([]);
  const [categorias,setCategorias] = useState<Fila[]>([]);
  const [subcategorias,setSubcategorias] = useState<Fila[]>([]);
  const [cargando,setCargando] = useState(true);
  const [ocupado,setOcupado] = useState(false);
  const [error,setError] = useState('');
  const [mensaje,setMensaje] = useState('');
  const [busqueda,setBusqueda] = useState('');
  const [orden,setOrden] = useState('id');
  const [asc,setAsc] = useState(false);
  const [pagina,setPagina] = useState(1);
  const [editando,setEditando] = useState<Fila | null>(null);
  const [original,setOriginal] = useState<Fila | null>(null);
  const [nuevo,setNuevo] = useState(false);
  const bloqueo = useRef(false);
  const config = TABLAS.find(t=>t.nombre===tabla)!;
  const recargar = useCallback(async (t: Tabla) => {
    setCargando(true);setError('');setFilas([]);
    try {
      const c = TABLAS.find(x=>x.nombre===t)!;
      const [datos,cats,subs] = await Promise.all([
        leerCompleto(t,c.clave),leerCompleto('categorias_carpetas','categoria'),leerCompleto('subcategorias_carpetas','id'),
      ]);
      setFilas(datos);setCategorias(cats);setSubcategorias(subs);
    } catch(e) { console.error(e);setError('No se han podido leer todos los registros. No se muestran datos parciales.'); }
    finally {setCargando(false);}
  },[]);
  useEffect(()=>{void recargar(tabla);},[tabla,recargar]);

  // ============================================================
  // SECCIÓN 4. BÚSQUEDA, ORDENACIÓN Y PAGINACIÓN VISUAL
  // ============================================================
  const filtradas = useMemo(()=>filas.filter(f=>config.columnas.some(c=>texto(f[c]).toLocaleLowerCase('es').includes(busqueda.toLocaleLowerCase('es'))))
    .sort((a,b)=>{
      const va=a[orden],vb=b[orden];
      const cmp = va==null ? (vb==null?0:-1) : vb==null?1 :
        typeof va==='number' && typeof vb==='number' ? va-vb : texto(va).localeCompare(texto(vb),'es',{numeric:true});
      return asc?cmp:-cmp;
    }),[filas,busqueda,orden,asc,config]);
  const paginas=Math.max(1,Math.ceil(filtradas.length/POR_PAGINA));
  const visibles=filtradas.slice((Math.min(pagina,paginas)-1)*POR_PAGINA,Math.min(pagina,paginas)*POR_PAGINA);
  function cambiarTabla(t:Tabla){setTabla(t);setBusqueda('');setPagina(1);setOrden(TABLAS.find(c=>c.nombre===t)!.clave);setAsc(false);setEditando(null);setMensaje('');}

  // ============================================================
  // SECCIÓN 5. CATÁLOGOS Y CAMPOS PERMITIDOS
  // ============================================================
  function opcionesSub(cat:string) { return subcategorias.filter(s=>s.categoria===cat && s.activa!==false).map(s=>texto(s.subcategoria)); }
  function validarClasificacion(f:Fila,catCol:string,subCol:string) {
    const cat=texto(f[catCol]),sub=texto(f[subCol]);
    if (!categorias.some(c=>c.categoria===cat)) throw new Error('Selecciona una categoría existente.');
    if (!subcategorias.some(s=>s.categoria===cat && s.subcategoria===sub)) throw new Error('Selecciona una subcategoría de esa categoría.');
  }
  function editar(f:Fila){setOriginal({...f});setEditando({...f});setNuevo(false);setError('');}
  function crear(){
    const f:Fila = tabla==='subcategorias_carpetas' ? {categoria:'',subcategoria:'',activa:true} :
      {patron:'',categoria:'',subcategoria:'',descripcion:'',activa:true,prioridad:100};
    setOriginal(null);setEditando(f);setNuevo(true);setError('');
  }
  function cambiarCampo(c:string,v:Valor){
    setEditando(prev=>prev ? {...prev,[c]:v,...((c==='categoria'||c==='Categoria')?{[c==='Categoria'?'Subcategoria':'subcategoria']:''}:{})}:prev);
  }
  function campoEditable(c:string) { return config.editables.includes(c); }
  function control(c:string,f:Fila) {
    const valor=f[c];
    if (c==='categoria'||c==='Categoria') return <select style={input} value={texto(valor)} onChange={e=>cambiarCampo(c,e.target.value)}>
      <option value="">Selecciona...</option>{categorias.map(cat=><option key={texto(cat.categoria)} value={texto(cat.categoria)}>{texto(cat.categoria)}</option>)}
    </select>;
    if (c==='subcategoria'||c==='Subcategoria') {
      if (tabla==='subcategorias_carpetas') return <input style={input} value={texto(valor)} onChange={e=>cambiarCampo(c,e.target.value)}/>;
      const cat=texto(f[c==='Subcategoria'?'Categoria':'categoria']);
      return <select style={input} value={texto(valor)} onChange={e=>cambiarCampo(c,e.target.value)}>
        <option value="">Selecciona...</option>{opcionesSub(cat).map(s=><option key={s}>{s}</option>)}
      </select>;
    }
    if (c==='activa') return <select style={input} value={String(valor===true)} onChange={e=>cambiarCampo(c,e.target.value==='true')}><option value="true">Sí</option><option value="false">No</option></select>;
    if (c==='Usuario') return <select style={input} value={texto(valor)} onChange={e=>cambiarCampo(c,e.target.value)}><option value="">Selecciona...</option>{['Ana','Marcos','Auto'].map(u=><option key={u}>{u}</option>)}</select>;
    if (c==='Fecha'||c==='fecha_valor') return <input type="date" style={input} value={texto(valor)} onChange={e=>cambiarCampo(c,e.target.value)}/>;
    if (c==='in_amount'||c==='Importe'||c==='prioridad') return <input type="text" inputMode="decimal" style={input} value={texto(valor)} onChange={e=>cambiarCampo(c,e.target.value)}/>;
    return <input style={input} value={texto(valor)} onChange={e=>cambiarCampo(c,e.target.value)}/>;
  }

  // ============================================================
  // SECCIÓN 6. COMPROBACIÓN DE SUBCATEGORÍAS EN USO
  // Se bloquea el borrado de nombres referenciados en textos históricos.
  // ============================================================
  async function subcategoriaUsada(cat:string,sub:string) {
    const consultas = await Promise.all([
      supabase.from('gastos').select('id').eq('Categoria',cat).eq('Subcategoria',sub).limit(1),
      supabase.from('gastos_oficiales').select('id').eq('categoria',cat).eq('subcategoria',sub).limit(1),
      supabase.from('conceptos_recurrentes').select('id').eq('categoria',cat).eq('subcategoria',sub).limit(1),
    ]);
    if (consultas.some(r=>r.error)) throw new Error('No se pudieron comprobar las referencias.');
    return consultas.some(r=>(r.data??[]).length>0);
  }

  // ============================================================
  // SECCIÓN 7. VALIDACIÓN Y GUARDADO DE FILAS
  // ============================================================
  async function guardar() {
    if (!editando||bloqueo.current) return;
    bloqueo.current=true;setOcupado(true);setError('');setMensaje('');
    try {
      const f={...editando};
      if (tabla==='carpetas') f.in_amount=numero(f.in_amount);
      if (tabla==='gastos') {
        if (!fechaValida(texto(f.Fecha))) throw new Error('Fecha no válida.');
        f.Importe=numero(f.Importe);
        validarClasificacion(f,'Categoria','Subcategoria');
        if (!['Ana','Marcos','Auto'].includes(texto(f.Usuario))) throw new Error('Usuario no válido.');
      }
      if (tabla==='gastos_oficiales') {
        if (!fechaValida(texto(f.fecha_valor))) throw new Error('Fecha de valor no válida.');
        validarClasificacion(f,'categoria','subcategoria');
      }
      if (tabla==='conceptos_recurrentes') {
        if (!texto(f.patron).trim()) throw new Error('El patrón es obligatorio.');
        validarClasificacion(f,'categoria','subcategoria');
        f.prioridad=numero(f.prioridad,true);
      }
      if (tabla==='subcategorias_carpetas') {
        if (!texto(f.subcategoria).trim()) throw new Error('El nombre es obligatorio.');
        if (!categorias.some(c=>c.categoria===f.categoria)) throw new Error('Categoría inexistente.');
        if (!nuevo && original && (f.subcategoria!==original.subcategoria || f.categoria!==original.categoria) &&
          await subcategoriaUsada(texto(original.categoria),texto(original.subcategoria)))
          throw new Error('La subcategoría está utilizada. No se puede renombrar ni cambiar de categoría; puedes desactivarla.');
      }
      if (nuevo) {
        if (!config.crear) throw new Error('No se permite añadir filas en esta tabla.');
        const columnas=tabla==='subcategorias_carpetas' ? ['categoria','subcategoria','activa'] : ['patron','categoria','subcategoria','descripcion','activa','prioridad'];
        const payload=Object.fromEntries(columnas.map(c=>[c,f[c]]));
        // La tabla conceptos_recurrentes no documenta un valor por defecto para id.
        // Evitamos inventar un id: se calcula uno disponible consultando la tabla.
        if (tabla==='conceptos_recurrentes') {
          const todos=await leerCompleto('conceptos_recurrentes','id');
          payload.id=Math.max(0,...todos.map(r=>Number(r.id)||0))+1;
        }
        const {data,error:e}=await supabase.from(tabla).insert(payload).select(config.clave);
        if (e||data?.length!==1) throw new Error('No se pudo insertar. Comprueba si ya existe el registro.');
      } else {
        if (!original) throw new Error('Falta la fila original.');
        const cambios:Record<string,Valor>={};
        for (const c of config.editables) if (f[c]!==original[c]) cambios[c]=f[c];
        
        if (!Object.keys(cambios).length) {setEditando(null);return;}
        if (tabla==='gastos') {
          const {data:rel,error:e}=await supabase.from('gastos_oficiales').select('id,fecha_valor,categoria,subcategoria,descripcion').eq('gasto_manual_id',original.id);
          if (e||!rel) throw new Error('No se pudo verificar el vínculo bancario.');
          if (rel.length>1) throw new Error('Hay varios oficiales vinculados: edición bloqueada.');
          if (rel.length) {
            if ('Importe' in cambios) throw new Error('No se puede modificar el importe vinculado.');
            if ('Usuario' in cambios) throw new Error('No se cambia el usuario vinculado.');
            const o=rel[0];
            const actualOf={fecha_valor:o.fecha_valor,categoria:o.categoria,subcategoria:o.subcategoria,descripcion:o.descripcion};
            const nuevoOf={fecha_valor:f.Fecha,categoria:f.Categoria,subcategoria:f.Subcategoria,descripcion:f.Descripcion};
            const {data:guardado,error:e1}=await supabase.from('gastos_oficiales').update(nuevoOf).eq('id',o.id).eq('gasto_manual_id',original.id).select('id');
            if (e1||guardado?.length!==1) throw new Error('No se pudo actualizar el oficial.');
            const {data:manual,error:e2}=await supabase.from('gastos').update(cambios).eq('id',original.id).select('id');
            if (e2||manual?.length!==1) {
              const {data:revertido,error:e3}=await supabase.from('gastos_oficiales').update(actualOf).eq('id',o.id).select('id');
              if (e3||revertido?.length!==1) throw new Error('ERROR GRAVE: revisa ambos registros en Supabase.');
              throw new Error('No se guardó el manual; se revirtió el oficial.');
            }
            setEditando(null);await recargar(tabla);setMensaje('Cambios guardados y sincronizados.');return;
          }
        }
        if (tabla==='gastos_oficiales' && original.gasto_manual_id!=null) {
          // Sin transacción SQL: mismo patrón de compensación que DashboardMovimientos.
          const {data:manual,error:em}=await supabase.from('gastos').select('id').eq('id',original.gasto_manual_id).single();
          if (em||!manual) throw new Error('No se encontró el gasto manual vinculado.');
          const manualCambios:Record<string,Valor>={};
          if ('fecha_valor' in cambios) manualCambios.Fecha=f.fecha_valor;
          if ('categoria' in cambios) manualCambios.Categoria=f.categoria;
          if ('subcategoria' in cambios) manualCambios.Subcategoria=f.subcategoria;
          if ('descripcion' in cambios) manualCambios.Descripcion=f.descripcion;
          const {data:of,error:eo}=await supabase.from('gastos_oficiales').update(cambios).eq('id',original.id).select('id');
          if (eo||of?.length!==1) throw new Error('No se pudo guardar el oficial.');
          if (Object.keys(manualCambios).length) {
            const {data:man,error:ee}=await supabase.from('gastos').update(manualCambios).eq('id',original.gasto_manual_id).select('id');
            if (ee||man?.length!==1) {
              const antes=Object.fromEntries(Object.keys(cambios).map(c=>[c,original[c]]));
              const {data:rev,error:er}=await supabase.from('gastos_oficiales').update(antes).eq('id',original.id).select('id');
              if (er||rev?.length!==1) throw new Error('ERROR GRAVE: revisa ambas tablas en Supabase.');
              throw new Error('No se guardó el manual; se revirtió el oficial.');
            }
          }
          setEditando(null);await recargar(tabla);setMensaje('Oficial y manual sincronizados.');return;
        }
        const {data,error:e}=await supabase.from(tabla).update(cambios).eq(config.clave,original[config.clave]).select(config.clave);
        if (e||data?.length!==1) throw new Error('No se pudo guardar la fila.');
      }
      setEditando(null);await recargar(tabla);setMensaje('Registro guardado correctamente.');
    } catch(e) {setError(e instanceof Error?e.message:'Error al guardar.');}
    finally {bloqueo.current=false;setOcupado(false);}
  }

  // ============================================================
  // SECCIÓN 8. BORRADO CONTROLADO DE SUBCATEGORÍAS
  // ============================================================
  async function borrar(f:Fila) {
    if (tabla!=='subcategorias_carpetas'||bloqueo.current) return;
    if (!window.confirm('¿Eliminar esta subcategoría definitivamente?')) return;
    bloqueo.current=true;setOcupado(true);setError('');
    try {
      if (await subcategoriaUsada(texto(f.categoria),texto(f.subcategoria))) throw new Error('Subcategoría utilizada: desactívala en lugar de borrarla.');
      const {data,error:e}=await supabase.from('subcategorias_carpetas').delete().eq('id',f.id).select('id');
      if (e||data?.length!==1) throw new Error('No se pudo eliminar la subcategoría.');
      await recargar(tabla);setMensaje('Subcategoría eliminada.');
    } catch(e) {setError(e instanceof Error?e.message:'Error al eliminar.');}
    finally {bloqueo.current=false;setOcupado(false);}
  }

  // ============================================================
  // SECCIÓN 9. EXPORTACIÓN COMPLETA SIN FILTROS
  // ============================================================
  async function exportar(t:Tabla) {
    if (bloqueo.current) return;
    bloqueo.current=true;setOcupado(true);setError('');
    try {
      const c=TABLAS.find(x=>x.nombre===t)!;
      const datos=await leerCompleto(t,c.clave);
      const hoja=XLSX.utils.json_to_sheet(datos.map(f=>Object.fromEntries(c.columnas.map(col=>[col,f[col]??null]))),{header:c.columnas});
      if (!datos.length) XLSX.utils.sheet_add_aoa(hoja,[c.columnas],{origin:'A1'});
      const libro=XLSX.utils.book_new();XLSX.utils.book_append_sheet(libro,hoja,t.slice(0,31));
      XLSX.writeFile(libro,`${t}.xlsx`);
      setMensaje(`Exportados ${datos.length} registros de ${t}.`);
    } catch(e) {setError(e instanceof Error?e.message:'Error exportando. No se ha generado un Excel parcial.');}
    finally {bloqueo.current=false;setOcupado(false);}
  }

  // ============================================================
  // SECCIÓN 10. BOTONES DE TABLAS Y DESCARGA
  // ============================================================
  return <main style={{minWidth:0,color:'#0f172a'}}>
    <h1 style={{fontSize:26,fontWeight:750}}>BASE DATOS</h1>
    <p style={{fontSize:13,color:'#475569'}}>Consulta y edición limitada de las tablas originales de Supabase. Exportación completa independiente de la búsqueda.</p>
    <div style={{display:'flex',flexWrap:'wrap',gap:8,marginBottom:16}}>
      {TABLAS.map(t=><button key={t.nombre} type="button" disabled={ocupado} onClick={()=>cambiarTabla(t.nombre)} style={{...boton,background:tabla===t.nombre?'#2563eb':'#334155'}}>{t.nombre}</button>)}
    </div>
    <section style={panel}>
      <div style={{display:'flex',gap:10,flexWrap:'wrap',alignItems:'end'}}>
        <label style={{fontSize:13,fontWeight:600}}>Buscar en {tabla}<input style={input} value={busqueda} onChange={e=>{setBusqueda(e.target.value);setPagina(1);}} placeholder="Buscar cualquier columna..."/></label>
        <button type="button" disabled={ocupado} style={{...boton,background:'#047857'}} onClick={()=>void exportar(tabla)}>Descargar {tabla}.xlsx</button>
        {config.crear&&<button type="button" disabled={ocupado||cargando||!!error} style={{...boton,background:'#2563eb'}} onClick={crear}>+ Añadir fila</button>}
        <button type="button" disabled={ocupado} style={{...boton,background:'#64748b'}} onClick={()=>void recargar(tabla)}>Actualizar</button>
      </div>
      <p style={{fontSize:13,color:'#475569'}}>Registros: {filtradas.length} de {filas.length}. Columnas bloqueadas visibles sin edición.</p>
    </section>
    {error&&<p role="alert" style={alerta}>{error}</p>}{mensaje&&<p role="status" style={{...alerta,background:'#dcfce7',color:'#166534'}}>{mensaje}</p>}
    {cargando?<p>Cargando registros...</p>:!error&&<>
      {/* ========================================================
          SECCIÓN 11. TABLA ORIGINAL CON ORDEN Y ACCIONES
          ======================================================== */}
      <div style={{...panel,overflowX:'auto',padding:0}}><table style={{borderCollapse:'collapse',width:'100%',fontSize:13}}>
        <thead><tr style={{background:'#e2e8f0'}}><th style={celda}>Acciones</th>{config.columnas.map(c=><th key={c} style={celda}><button type="button" onClick={()=>{setAsc(orden===c?!asc:true);setOrden(c);setPagina(1);}} style={{border:0,background:'transparent',fontWeight:700,cursor:'pointer'}}>{c} ↕</button></th>)}</tr></thead>
        <tbody>{visibles.map((f,i)=><tr key={texto(f[config.clave])} style={{background:i%2?'#f8fafc':'white'}}>
          <td style={celda}>{config.editables.length>0&&<button type="button" disabled={ocupado} onClick={()=>editar(f)}>Editar</button>}{config.borrar&&<button type="button" disabled={ocupado} onClick={()=>void borrar(f)} style={{marginLeft:8,color:'#b91c1c'}}>Borrar</button>}</td>
          {config.columnas.map(c=><td key={c} style={{...celda,whiteSpace:'nowrap'}}>{f[c]===null?'NULL':typeof f[c]==='boolean'?(f[c]?'true':'false'):texto(f[c])}</td>)}
        </tr>)}</tbody>
      </table>{!visibles.length&&<p style={{padding:15}}>Sin registros.</p>}</div>
      <div style={{display:'flex',gap:12,alignItems:'center',justifyContent:'flex-end'}}>
        <button type="button" disabled={pagina<=1} onClick={()=>setPagina(p=>p-1)}>Anterior</button><span>Página {Math.min(pagina,paginas)} de {paginas}</span>
        <button type="button" disabled={pagina>=paginas} onClick={()=>setPagina(p=>p+1)}>Siguiente</button>
      </div>
    </>}
    {/* ========================================================
        SECCIÓN 12. VENTANA DE EDICIÓN Y CREACIÓN
        ======================================================== */}
    {editando&&<div style={fondo}><section role="dialog" aria-modal="true" aria-label="Editar registro" style={modal}>
      <h2 style={{fontSize:20,marginTop:0}}>{nuevo?'Añadir':'Editar'} · {tabla}</h2>
      <p style={{fontSize:12,color:'#64748b'}}>Solo se guardan las columnas autorizadas. Los identificadores permanecen bloqueados.</p>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))',gap:12}}>
        {(nuevo ? config.editables : config.columnas).map(c=><label key={c} style={{fontSize:13,fontWeight:600}}>{c}
          {campoEditable(c)?control(c,editando):<div style={{...input,background:'#e2e8f0',minHeight:40}}>{texto(editando[c])||'NULL'} 🔒</div>}
        </label>)}
      </div>
      <div style={{display:'flex',justifyContent:'flex-end',gap:10,marginTop:20}}>
        <button type="button" disabled={ocupado} style={{...boton,background:'#64748b'}} onClick={()=>{setEditando(null);setError('');}}>Cancelar</button>
        <button type="button" disabled={ocupado} style={{...boton,background:'#2563eb'}} onClick={()=>void guardar()}>{ocupado?'Guardando...':'Guardar'}</button>
      </div>
    </section></div>}
  </main>;
}
// ============================================================
// SECCIÓN 13. ESTILOS REUTILIZABLES
// ============================================================
const panel={background:'white',borderRadius:13,padding:16,marginBottom:15,boxShadow:'0 2px 8px rgba(0,0,0,.06)'} as const;
const input={display:'block',width:'100%',boxSizing:'border-box',marginTop:5,padding:9,border:'1px solid #cbd5e1',borderRadius:8,background:'#f8fafc',color:'#0f172a',fontSize:14} as const;
const boton={border:0,borderRadius:8,padding:'10px 14px',color:'white',fontWeight:700,cursor:'pointer'} as const;
const celda={padding:'10px 12px',borderBottom:'1px solid #e2e8f0',textAlign:'left',verticalAlign:'top'} as const;
const alerta={padding:12,borderRadius:9,background:'#fee2e2',color:'#991b1b'} as const;
const fondo={position:'fixed',inset:0,zIndex:9999,background:'rgba(0,0,0,.55)',display:'flex',justifyContent:'center',alignItems:'center',padding:14} as const;
const modal={width:'100%',maxWidth:850,maxHeight:'90vh',overflowY:'auto',boxSizing:'border-box',background:'white',padding:22,borderRadius:15} as const;
