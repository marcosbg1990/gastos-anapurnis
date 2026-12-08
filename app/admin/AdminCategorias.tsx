'use client';

// ============================================================
// SECCIÓN 1. IMPORTACIONES Y TIPOS
// Panel de consulta web. No escribe en Supabase.
// ============================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ResponsiveContainer, LineChart, Line, CartesianGrid,
  XAxis, YAxis, Tooltip, ReferenceLine, PieChart, Pie, Cell, Legend,
} from 'recharts';
import { supabase } from '../../lib/supabase';

type Carpeta = {
  id: number;
  anio: number;
  mes: number;
  categoria: string;
  in_amount: number;
  out_amount: number;
  cash: number;
};
type Serie = {
  mes: string;
  IN: number | null;
  OUT: number | null;
  CASH: number | null;
};
type Oficial = {
  id: number; fecha_valor: string | null; importe: number | null;
  categoria: string | null; subcategoria: string | null;
  descripcion: string | null; concepto: string | null;
};
type Metrica = 'IN' | 'OUT' | 'CASH';

// ============================================================
// SECCIÓN 2. CONFIGURACIÓN EXISTENTE DE CARPETAS
// Los máximos coinciden con DashboardAnual y CarpetaCard.
// Si se modifican allí, revisar también esta sección.
// ============================================================
const MAXIMOS: Record<string, number> = {
  FIJOS: 1500, GENERAL: 1000, COMIDA: 700, LARA_LUCA: 1000,
  HOGAR: 7000, OCIO: 300, VIAJES: 5000, VEHÍCULOS: 40000,
  TECNOLOGÍA: 1500, ROPA: 300, CAPRICHOS: 200,
  FUTURO_LYL: 5000, AHORRO: 10000,
};
// ============================================================
// SECCIÓN 2B. IMPORTES RECOMENDADOS DE CARPETAS
// Solo referencia visual; no se aplican ni guardan automáticamente.
// Sincronizar con Carpetas/CarpetaCard.tsx si cambian allí.
// ============================================================
const RECOMENDADOS: Record<string, number> = {
  FIJOS: 1239, GENERAL: 510, COMIDA: 500, LARA_LUCA: 600,
  HOGAR: 550, OCIO: 160, VIAJES: 170, VEHÍCULOS: 620,
  TECNOLOGÍA: 70, ROPA: 30, CAPRICHOS: 65,
  FUTURO_LYL: 70, AHORRO: 200,
};
const ORDEN = [
  'FIJOS', 'GENERAL', 'COMIDA', 'LARA_LUCA', 'HOGAR', 'OCIO',
  'VIAJES', 'VEHÍCULOS', 'TECNOLOGÍA', 'ROPA', 'CAPRICHOS',
  'FUTURO_LYL', 'AHORRO',
];
const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];
const COLORES: Record<Metrica, string> = {
  IN: '#16a34a', OUT: '#dc2626', CASH: '#2563eb',
};

// ============================================================
// SECCIÓN 3. FUNCIONES DE FECHA, CÁLCULO Y FORMATO
// No confundir CASH guardado con saldo bancario conciliado.
// ============================================================
function clave(anio: number, mes: number): number {
  return anio * 100 + mes;
}
function periodoAnterior(anio: number, mes: number) {
  return mes === 1 ? { anio: anio - 1, mes: 12 } : { anio, mes: mes - 1 };
}
function periodosUltimos12(anio: number, mes: number) {
  return Array.from({ length: 12 }, (_, i) => {
    const fecha = new Date(anio, mes - 12 + i, 1);
    return { anio: fecha.getFullYear(), mes: fecha.getMonth() + 1 };
  });
}
function moneda(valor: number): string {
  return valor.toLocaleString('es-ES', {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  }) + ' €';
}
function porcentajeTexto(valor: number): string {
  return valor.toLocaleString('es-ES', {
    minimumFractionDigits: 1, maximumFractionDigits: 1,
  }) + ' %';
}
function numeroSeguro(valor: number): number {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}
function colorNivel(cash: number, porcentaje: number): string {
  if (cash < 0) return '#dc2626';
  if (porcentaje < 20) return '#f97316';
  if (porcentaje > 90) return '#16a34a';
  return '#2563eb';
}
function posicionOrden(categoria: string): number {
  const i = ORDEN.indexOf(categoria);
  return i < 0 ? 999 : i;
}

export default function AdminCategorias() {
  // ============================================================
  // SECCIÓN 4. ESTADOS Y SELECCIÓN DE CARPETA
  // ============================================================
  const [mes, setMes] = useState(() => new Date().getMonth() + 1);
  const [anio, setAnio] = useState(() => new Date().getFullYear());
  const [seleccionada, setSeleccionada] = useState<string | null>(null);
  const [visibles, setVisibles] = useState<Record<Metrica, boolean>>({
    IN: true, OUT: true, CASH: true,
  });
  const [filas, setFilas] = useState<Carpeta[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [oficiales, setOficiales] = useState<Oficial[]>([]);
  const [cargandoOficiales, setCargandoOficiales] = useState(true);
  const [errorOficiales, setErrorOficiales] = useState('');
  const [entradaIN, setEntradaIN] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState('');
  const bloqueo = useRef(false);
  const [revision, setRevision] = useState(0);

  // ============================================================
  // SECCIÓN 5. LECTURA PAGINADA DEL HISTÓRICO DE CARPETAS
  // Se lee el mes elegido, los 11 anteriores y un mes adicional
  // para comparar CASH. Una página fallida invalida la lectura.
  // No se recalculan ni modifican IN, OUT o CASH.
  // ============================================================
  useEffect(() => {
    let activo = true;
    async function cargar() {
      setCargando(true);
      setError('');
      setFilas([]);
      try {
        const periodos = periodosUltimos12(anio, mes);
        const primero = periodoAnterior(periodos[0].anio, periodos[0].mes);
        const inicio = clave(primero.anio, primero.mes);
        const fin = clave(anio, mes);
        const acumulado: Carpeta[] = [];
        for (let desde = 0; ; desde += 500) {
          const { data, error: fallo } = await supabase
            .from('carpetas')
            .select('id,anio,mes,categoria,in_amount,out_amount,cash')
            .order('id', { ascending: true })
            .range(desde, desde + 499);
          if (fallo) throw fallo;
          const bloque = (data ?? []) as Carpeta[];
          acumulado.push(...bloque.filter(c =>
            clave(Number(c.anio), Number(c.mes)) >= inicio &&
            clave(Number(c.anio), Number(c.mes)) <= fin
          ));
          if (bloque.length < 500) break;
        }
        if (activo) setFilas(acumulado);
      } catch (fallo) {
        console.error('Error leyendo Carpetas', fallo);
        if (activo) {
          setFilas([]);
          setError('No se ha podido leer el histórico completo de Carpetas.');
        }
      } finally {
        if (activo) setCargando(false);
      }
    }
    void cargar();
    return () => { activo = false; };
  }, [anio, mes, revision]);

  // ============================================================
  // SECCION 6. TOTALES DEL MES SELECCIONADO Y DEL ANTERIOR
  // ============================================================
  const previo = periodoAnterior(anio, mes);
  const nombreActual = `${MESES[mes - 1]} ${anio}`;
  const nombrePrevio = `${MESES[previo.mes - 1]} ${previo.anio}`;
  const carpetasMes = useMemo(() => filas.filter(c =>
    Number(c.anio) === anio && Number(c.mes) === mes)
    .sort((a,b) => posicionOrden(a.categoria)-posicionOrden(b.categoria) ||
      a.categoria.localeCompare(b.categoria,'es')), [filas,anio,mes]);
  const carpetasPrevias = useMemo(() => filas.filter(c =>
    Number(c.anio) === previo.anio && Number(c.mes) === previo.mes),
    [filas,previo.anio,previo.mes]);
  const sumar = (datos: Carpeta[]) => datos.reduce((acc,c) => ({
    IN: acc.IN + numeroSeguro(c.in_amount),
    OUT: acc.OUT + numeroSeguro(c.out_amount),
    CASH: acc.CASH + numeroSeguro(c.cash),
  }), {IN:0,OUT:0,CASH:0});
  const totales = useMemo(() => sumar(carpetasMes),[carpetasMes]);
  const totalesAnterior = useMemo(() => sumar(carpetasPrevias),[carpetasPrevias]);
  const actual = carpetasMes.find(c => c.categoria === seleccionada) ?? null;
  const anteriorSeleccionada = carpetasPrevias.find(c => c.categoria === seleccionada) ?? null;
  const opcionesAnios = Array.from(new Set([
    anio, new Date().getFullYear(),
    ...Array.from({length:9},(_,i)=>new Date().getFullYear()-7+i),
  ])).sort((a,b)=>b-a);

  // ============================================================
  // SECCION 6B. MOVIMIENTOS BANCARIOS OFICIALES DE AMBOS MESES
  // Solo fecha_valor y fuente bancaria, nunca gastos manuales.
  // Paginacion completa: no mostrar importes parciales si falla.
  // ============================================================
  useEffect(() => {
    let vigente = true;
    async function cargarOficiales() {
      setCargandoOficiales(true); setErrorOficiales(''); setOficiales([]);
      try {
        const desde = `${previo.anio}-${String(previo.mes).padStart(2,'0')}-01`;
        const siguiente = new Date(anio, mes, 1);
        const hasta = `${siguiente.getFullYear()}-${String(siguiente.getMonth()+1).padStart(2,'0')}-01`;
        const acumulado: Oficial[] = [];
        for (let inicio=0;;inicio+=500) {
          const {data,error:fallo} = await supabase.from('gastos_oficiales')
            .select('id,fecha_valor,importe,categoria,subcategoria,descripcion,concepto')
            .gte('fecha_valor',desde).lt('fecha_valor',hasta)
            .order('id',{ascending:true}).range(inicio,inicio+499);
          if (fallo) throw fallo;
          const lote = (data ?? []) as Oficial[];
          acumulado.push(...lote);
          if (lote.length < 500) break;
        }
        if (vigente) setOficiales(acumulado);
      } catch(e) {
        console.error(e);
        if (vigente) setErrorOficiales('No se pudieron leer todos los movimientos oficiales.');
      } finally { if (vigente) setCargandoOficiales(false); }
    }
    void cargarOficiales();
    return () => { vigente=false; };
  },[anio,mes,previo.anio,previo.mes,revision]);
  const movimientosActuales = oficiales.filter(o => o.fecha_valor?.slice(0,7) ===
    `${anio}-${String(mes).padStart(2,'0')}`);
  const ingresosBanco = movimientosActuales.filter(o => o.categoria === 'INGRESO')
    .reduce((s,o)=>s+numeroSeguro(o.importe ?? 0),0);
  const pendiente = Math.round((ingresosBanco-totales.IN)*100)/100;
  const movimientosPrevios = oficiales.filter(o => o.fecha_valor?.slice(0,7) ===
    `${previo.anio}-${String(previo.mes).padStart(2,'0')}` &&
    o.categoria === seleccionada && o.categoria !== 'INGRESO')
    .sort((a,b)=>(b.fecha_valor??'').localeCompare(a.fecha_valor??'') || b.id-a.id);
  const desglose = Object.entries(movimientosPrevios.reduce<Record<string,number>>((acc,o)=>{
    const sub=o.subcategoria?.trim() || 'Sin subcategoria';
    acc[sub]=(acc[sub]??0)-numeroSeguro(o.importe??0);
    return acc;
  },{})).filter(([,v])=>v>0).map(([name,value])=>({name,value}));

  // ============================================================
  // SECCION 6C. GUARDAR IN DEL MES SELECCIONADO
  // Se actualizan IN y CASH de una fila existente, nunca OUT.
  // CASH = CASH anterior + IN actual + OUT actual (OUT con signo).
  // No se modifica automaticamente el mes posterior: si existe,
  // se bloquea para evitar romper la cadena de saldos.
  // ============================================================
  const guardarIN = useCallback(async () => {
    if (!actual || bloqueo.current || cargando || cargandoOficiales || error || errorOficiales) return;
    bloqueo.current=true; setGuardando(true); setMensaje('');
    try {
      const texto=entradaIN.trim().replace(',','.');
      if (!/^\d+(?:\.\d{1,2})?$/.test(texto)) throw new Error('Introduce un IN positivo con hasta dos decimales.');
      const nuevoIN=Number(texto);
      if (!Number.isFinite(nuevoIN)) throw new Error('IN no valido.');
      if (!anteriorSeleccionada) throw new Error('Falta el CASH del mes anterior. No se puede recalcular de forma segura.');
      const {data:posteriores,error:ePosteriores}=await supabase.from('carpetas')
        .select('id,anio,mes').eq('categoria',actual.categoria)
        .or(`anio.gt.${anio},and(anio.eq.${anio},mes.gt.${mes})`).limit(1);
      if (ePosteriores) throw ePosteriores;
      if ((posteriores??[]).length) throw new Error('Existen meses posteriores de esta carpeta. Guardado bloqueado para no desajustar su CASH.');
      const {data:fresco,error:eLectura}=await supabase.from('carpetas')
        .select('id,in_amount,out_amount,cash').eq('id',actual.id).single();
      if (eLectura || !fresco) throw new Error('No se pudo comprobar el registro actual.');
      if (numeroSeguro(fresco.in_amount)!==numeroSeguro(actual.in_amount) ||
          numeroSeguro(fresco.out_amount)!==numeroSeguro(actual.out_amount) ||
          numeroSeguro(fresco.cash)!==numeroSeguro(actual.cash))
        throw new Error('La carpeta ha cambiado. Actualiza la pantalla antes de guardar.');
      const nuevoCash=Math.round((numeroSeguro(anteriorSeleccionada.cash)+nuevoIN+numeroSeguro(fresco.out_amount))*100)/100;
      const {data:guardado,error:eGuardar}=await supabase.from('carpetas')
        .update({in_amount:nuevoIN,cash:nuevoCash})
        .eq('id',actual.id).eq('in_amount',fresco.in_amount)
        .eq('out_amount',fresco.out_amount).eq('cash',fresco.cash).select('id');
      if (eGuardar || guardado?.length!==1) throw new Error('No se guardo. Recarga y comprueba si hubo cambios simultaneos.');
      setMensaje(`IN guardado en ${actual.categoria} para ${nombreActual}. Actualizando resúmenes...`);
      setRevision(n=>n+1);
    } catch(e) { setMensaje(e instanceof Error?e.message:'Error al guardar.'); }
    finally { bloqueo.current=false; setGuardando(false); }
  },[actual,anteriorSeleccionada,entradaIN,cargando,cargandoOficiales,error,errorOficiales,anio,mes,nombreActual]);
  useEffect(() => { setEntradaIN(actual ? numeroSeguro(actual.in_amount).toFixed(2) : ''); },[actual?.id,actual?.in_amount]);
  // ============================================================
  // SECCIÓN 7. EVOLUCIÓN DE 12 MESES DE LA CARPETA SELECCIONADA
  // Ausencia de registro = null. No inventar CASH igual a cero.
  // ============================================================
  const evolucion = useMemo<Serie[]>(() => {
    if (!seleccionada) return [];
    const mapa = new Map(filas
      .filter(c => c.categoria === seleccionada)
      .map(c => [clave(Number(c.anio), Number(c.mes)), c]));
    return periodosUltimos12(previo.anio, previo.mes).map(p => {
      const fila = mapa.get(clave(p.anio, p.mes));
      return {
        mes: `${String(p.mes).padStart(2, '0')}/${String(p.anio).slice(-2)}`,
        IN: fila ? numeroSeguro(fila.in_amount) : null,
        OUT: fila ? numeroSeguro(fila.out_amount) : null,
        CASH: fila ? numeroSeguro(fila.cash) : null,
      };
    });
  }, [filas, seleccionada, previo.anio, previo.mes]);

  // ============================================================
  // SECCION 8. DETALLE DEL MES ANTERIOR
  // El estado de la carpeta procede del CASH guardado del mes previo.
  // ============================================================
  // SECCIÓN 9. CABECERA Y FILTROS WEB
  // ============================================================
  return (
    <main style={{ width: '100%', minWidth: 0, color: '#0f172a' }}>
      <section style={{ ...panel, display: 'flex', alignItems: 'center',
        justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 750, margin: 0 }}>📁 Categorías · Carpetas</h1>
          <p style={{ fontSize: 13, color: '#64748b', margin: '6px 0 0' }}>
            Consulta de saldos guardados. Sin modificar presupuestos ni movimientos.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <label style={etiqueta}>Mes
            <select value={mes} style={selector} onChange={e => {
              setMes(Number(e.target.value)); setSeleccionada(null);
            }}>
              {MESES.map((nombre, i) => <option key={nombre} value={i + 1}>{nombre}</option>)}
            </select>
          </label>
          <label style={etiqueta}>Año
            <select value={anio} style={selector} onChange={e => {
              setAnio(Number(e.target.value)); setSeleccionada(null);
            }}>
              {opcionesAnios.map(valor => <option key={valor} value={valor}>{valor}</option>)}
            </select>
          </label>
        </div>
      </section>

      {cargando && <p role="status">Cargando Carpetas...</p>}
      {error && <p role="alert" style={{ ...panel, color: '#991b1b', background: '#fee2e2' }}>{error}</p>}
      {!cargando && !error && carpetasMes.length === 0 &&
        <p style={panel}>No hay Carpetas registradas para este mes.</p>}

      {!cargando && !error && carpetasMes.length > 0 && <>
        {/* ========================================================
            SECCIÓN 10. RESUMEN SUPERIOR: CASH, IN Y OUT
            ======================================================== */}
        <section aria-label="Resumen de Carpetas" style={{ display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 14, marginBottom: 20 }}>
          <div style={{ ...panel, marginBottom: 0, color: '#fff',
            background: 'linear-gradient(135deg,#0b2345,#2563eb)' }}>
            <div style={{ fontSize: 13 }}>SALDO TOTAL CASH · {nombreActual}</div>
            <strong style={{ display: 'block', fontSize: 27, marginTop: 8,
              overflowWrap: 'anywhere' }}>{moneda(totales.CASH)}</strong>
          </div>
          <div style={{ ...panel, marginBottom: 0, background: '#dcfce7' }}>
            <div style={{ fontSize: 13, color: '#166534' }}>IN por mes</div>
            <strong style={{ display: 'block', fontSize: 25, marginTop: 8,
              overflowWrap: 'anywhere' }}>{nombreActual}: {moneda(totales.IN)}<br />{nombrePrevio}: {moneda(totalesAnterior.IN)}</strong>
          </div>
          <div style={{ ...panel, marginBottom: 0, background: '#fee2e2' }}>
            <div style={{ fontSize: 13, color: '#991b1b' }}>OUT por mes</div>
            <strong style={{ display: 'block', fontSize: 25, marginTop: 8,
              overflowWrap: 'anywhere' }}>{nombreActual}: {moneda(totales.OUT)}<br />{nombrePrevio}: {moneda(totalesAnterior.OUT)}</strong>
          </div>
        </section>
        <p style={{ fontSize: 12, color: '#64748b', marginBottom: 18 }}>
          CASH registrado en Carpetas; no implica conciliación con el banco.
        </p>

        {/* ========================================================
            SECCION 10B. INGRESOS BANCARIOS DEL MES ACTUAL
            ======================================================== */}
        <section style={panel} aria-label={`Ingresos de ${nombreActual}`}>
          <h2 style={{fontSize:20,marginTop:0}}>Ingresos y reparto · {nombreActual}</h2>
          {cargandoOficiales ? <p>Cargando ingresos bancarios...</p> : errorOficiales ?
            <p role="alert" style={{color:'#b91c1c'}}>{errorOficiales}</p> :
            <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))',gap:12}}>
              <div><small>INGRESOS bancarios · {nombreActual}</small><strong style={{display:'block',fontSize:22}}>{moneda(ingresosBanco)}</strong></div>
              <div><small>IN repartido · {nombreActual}</small><strong style={{display:'block',fontSize:22}}>{moneda(totales.IN)}</strong></div>
              <div><small>PENDIENTE de repartir · {nombreActual}</small><strong style={{display:'block',fontSize:22,color:pendiente<0?'#b91c1c':pendiente===0?'#15803d':'#d97706'}}>{moneda(pendiente)}</strong></div>
            </div>}
          <p style={{fontSize:12,color:'#64748b'}}>Ingresos netos de movimientos oficiales clasificados como INGRESO por fecha de valor. Pendiente = ingresos menos IN de carpetas.</p>
        </section>
        {/* ========================================================
            SECCIÓN 11. CUADRÍCULA DE TARJETAS (OPCIÓN B)
            3-4 columnas en escritorio, adaptable a menor anchura.
            Cada tarjeta muestra CASH y su nivel respecto al máximo.
            ======================================================== */}
        <h2 style={{ fontSize: 20, margin: '0 0 12px' }}>Carpetas del mes · {nombreActual}</h2>
        <section aria-label="Carpetas del mes" style={{ display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,220px),1fr))',
          gap: 14, marginBottom: 22 }}>
          {carpetasMes.map(c => {
            const cash = numeroSeguro(c.cash);
            const maximo = MAXIMOS[c.categoria];
            const tieneMaximo = Number.isFinite(maximo) && maximo > 0;
            const porcentaje = tieneMaximo ? cash / maximo * 100 : null;
            const seleccionado = actual?.categoria === c.categoria;
            const color = porcentaje === null ? '#64748b' : colorNivel(cash, porcentaje);
            return (
              <button key={c.id} type="button" aria-pressed={seleccionado}
                onClick={() => setSeleccionada(seleccionado ? null : c.categoria)}
                style={{ ...tarjeta, background: seleccionado ? '#dbeafe' : '#fff',
                  border: seleccionado ? '2px solid #2563eb' : '2px solid #e2e8f0',
                  boxShadow: seleccionado ? '0 5px 16px rgba(37,99,235,.15)' : '0 2px 8px rgba(0,0,0,.05)' }}>
                <div style={{ fontSize: 15, fontWeight: 750, overflowWrap: 'anywhere' }}>
                  📁 {c.categoria}
                </div>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 14 }}>CASH disponible</div>
                <strong style={{ display: 'block', fontSize: 22, marginTop: 3,
                  overflowWrap: 'anywhere', color: cash < 0 ? '#b91c1c' : '#0f172a' }}>
                  {moneda(cash)}
                </strong>
                <div style={{ height: 12, borderRadius: 999, background: '#e2e8f0',
                  overflow: 'hidden', marginTop: 14 }}>
                  <div style={{ width: `${porcentaje === null ? 0 : Math.max(0, Math.min(100, porcentaje))}%`,
                    height: '100%', borderRadius: 999, background: color }} />
                </div>
                <div style={{ fontSize: 12, color: '#475569', marginTop: 9 }}>
                  {porcentaje === null ? 'Máximo no definido' :
                    `${porcentajeTexto(porcentaje)} del máximo`}
                </div>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 3 }}>
                  {porcentaje === null ? '' : cash > maximo ?
                    `Superado: ${moneda(cash - maximo)}` : `Faltan: ${moneda(maximo - cash)}`}
                </div>
              </button>
            );
          })}
        </section>

        {/* ========================================================
            SECCION 11B. ENTRADA DE IN PARA LA CARPETA SELECCIONADA
            ======================================================== */}
        {actual && <section style={panel}>
          <h3 style={{marginTop:0}}>Asignar IN · {actual.categoria} · {nombreActual}</h3>
          <p style={{fontSize:13,color:'#64748b'}}>Importe total del IN de este mes para la carpeta (sustituye el valor anterior, no lo suma).</p>
          <div style={{display:'flex',gap:12,alignItems:'end',flexWrap:'wrap'}}>
            <label style={etiqueta}>IN de {nombreActual} (€)
              <input type="text" inputMode="decimal" value={entradaIN} disabled={guardando}
                onChange={e=>setEntradaIN(e.target.value)} style={selector}/>
            </label>
            <div style={{fontSize:14,color:'#64748b',paddingBottom:10}}>
              Recomendado: <strong style={{color:'#334155'}}>
                {RECOMENDADOS[actual.categoria] === undefined
                  ? 'Sin recomendación'
                  : moneda(RECOMENDADOS[actual.categoria])}
              </strong>
            </div>
            <button type="button" disabled={guardando || cargandoOficiales || !!errorOficiales}
              onClick={()=>void guardarIN()} style={{...botonCerrar,background:'#2563eb',color:'white'}}>
              {guardando?'Guardando...':'Guardar IN'}
            </button>
          </div>
          {mensaje && <p role="status" style={{fontSize:13,color:'#475569'}}>{mensaje}</p>}
          <p style={{fontSize:12,color:'#64748b'}}>Se requiere CASH del mes anterior y ausencia de meses posteriores para garantizar el saldo.</p>
        </section>}
        {/* ========================================================
            SECCIÓN 12. DETALLE DE LA CARPETA SELECCIONADA
            Incluye IN, OUT, CASH y variación del CASH.
            ======================================================== */}
        {actual ? <section style={panel}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap'}}>
            <h2 style={{fontSize:21}}>Detalle · {actual.categoria} · {nombrePrevio}</h2>
            <button type="button" onClick={()=>setSeleccionada(null)} style={botonCerrar}>Cerrar detalle</button>
          </div>
          {anteriorSeleccionada ? <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(160px,1fr))',gap:12}}>
            {(['IN','OUT','CASH'] as Metrica[]).map(tipo=><div key={tipo} style={{padding:15,borderRadius:12,background:tipo==='IN'?'#dcfce7':tipo==='OUT'?'#fee2e2':'#dbeafe'}}>
              <small>{tipo} · {nombrePrevio}</small>
              <strong style={{display:'block',fontSize:21}}>{moneda(numeroSeguro(tipo==='IN'?anteriorSeleccionada.in_amount:tipo==='OUT'?anteriorSeleccionada.out_amount:anteriorSeleccionada.cash))}</strong>
            </div>)}
          </div> : <p>No existe registro de esta carpeta para {nombrePrevio}.</p>}
          <h3>Gastos oficiales · {nombrePrevio}</h3>
          {cargandoOficiales ? <p>Cargando movimientos...</p> : errorOficiales ? <p role="alert">{errorOficiales}</p> :
            movimientosPrevios.length===0 ? <p>No hay gastos oficiales de esta carpeta en {nombrePrevio}.</p> :
            <div style={{maxHeight:260,overflowY:'auto'}}><table style={{width:'100%',borderCollapse:'collapse',fontSize:13}}>
              <thead><tr><th style={celda}>Fecha</th><th style={celda}>Subcategoria</th><th style={celda}>Concepto</th><th style={celda}>Importe</th></tr></thead>
              <tbody>{movimientosPrevios.map(o=><tr key={o.id}>
                <td style={celda}>{o.fecha_valor}</td><td style={celda}>{o.subcategoria??'Sin subcategoria'}</td>
                <td style={celda}>{o.descripcion||o.concepto||''}</td><td style={celda}>{moneda(numeroSeguro(o.importe??0))}</td>
              </tr>)}</tbody>
            </table></div>}
          <h3>Distribucion de gastos · {nombrePrevio}</h3>
          {!cargandoOficiales && !errorOficiales && (desglose.length ?
            <div style={{height:300,width:'100%'}}><ResponsiveContainer width="100%" height="100%">
              <PieChart><Pie data={desglose} dataKey="value" nameKey="name" innerRadius={65} outerRadius={105}>
                {desglose.map((d,i)=><Cell key={d.name} fill={['#2563eb','#16a34a','#f97316','#a855f7','#06b6d4','#e11d48'][i%6]}/>)}</Pie>
                <Tooltip formatter={v=>moneda(Number(v))}/><Legend/>
              </PieChart>
            </ResponsiveContainer></div> : <p>No hay gasto neto positivo para representar.</p>)}
          <h3>Evolucion historica hasta {nombrePrevio}</h3>
          <div style={{display:'flex',gap:10,flexWrap:'wrap',marginBottom:14}}>
            {(['IN','OUT','CASH'] as Metrica[]).map(tipo=><button key={tipo} type="button"
              aria-pressed={visibles[tipo]} onClick={()=>setVisibles(v=>({...v,[tipo]:!v[tipo]}))}
              style={{...botonCerrar,background:visibles[tipo]?COLORES[tipo]:'#fff',color:visibles[tipo]?'#fff':COLORES[tipo]}}>{tipo}</button>)}
          </div>
          <div style={{width:'100%',height:370,minWidth:0}}><ResponsiveContainer width="100%" height="100%">
            <LineChart data={evolucion} margin={{top:10,right:24,bottom:4,left:8}}>
              <CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="mes"/><YAxis tickFormatter={v=>`${v}€`}/>
              <Tooltip formatter={v=>v==null?'Sin datos':moneda(Number(v))}/><ReferenceLine y={0} stroke="#64748b"/>
              {(['IN','OUT','CASH'] as Metrica[]).filter(t=>visibles[t]).map(t=><Line key={t} type="monotone" dataKey={t}
                stroke={COLORES[t]} strokeWidth={t==='CASH'?3.5:2.5} dot={{r:3}} connectNulls={false}/>)}
            </LineChart>
          </ResponsiveContainer></div>
          <p style={{fontSize:12,color:'#64748b'}}>Los meses sin registro no se consideran saldo cero.</p>
        </section> : <section style={{...panel,color:'#64748b'}}>Selecciona una carpeta para ver el detalle de {nombrePrevio}.</section>}
      </>}
    </main>
  );
}

// ============================================================
// SECCIÓN 14. ESTILOS REUTILIZABLES
// ============================================================
const panel = {
  background: '#fff', borderRadius: 16, padding: 20,
  marginBottom: 16, boxShadow: '0 2px 8px rgba(0,0,0,.05)',
} as const;
const etiqueta = {
  display: 'block', fontSize: 13, fontWeight: 700, color: '#334155',
} as const;
const selector = {
  display: 'block', minWidth: 145, minHeight: 42, marginTop: 5,
  padding: 9, border: '1px solid #cbd5e1', borderRadius: 10,
  background: '#f8fafc', color: '#0f172a', fontSize: 15,
} as const;
const tarjeta = {
  width: '100%', boxSizing: 'border-box', minWidth: 0, padding: 17,
  borderRadius: 15, textAlign: 'left', cursor: 'pointer', color: '#0f172a',
} as const;
const celda = {padding:10,borderBottom:'1px solid #e2e8f0',textAlign:'left' as const} as const;
const botonCerrar = {
  padding: '9px 14px', borderRadius: 9, border: '1px solid #cbd5e1',
  background: '#f8fafc', color: '#334155', cursor: 'pointer',
} as const;
