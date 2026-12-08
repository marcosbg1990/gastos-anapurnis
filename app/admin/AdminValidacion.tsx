'use client';
// ============================================================
// SECCION 1. IMPORTACIONES, TIPOS Y CONSTANTES
// Validacion mensual y guardado directo con respaldo y verificacion.
// ============================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';

type Carpeta = { id: number; anio: number; mes: number; categoria: string; in_amount: number; out_amount: number; cash: number };
type Oficial = { id: number; fecha_valor: string | null; importe: number | null; categoria: string | null; saldo_banco: number | null; estado_revision: string | null };
type Detalle = { carpeta: Carpeta; outOficial: number; cashEsperado: number | null; diferenciaOut: number; diferenciaCash: number | null };
type Mes = { clave: number; anio: number; mes: number; carpetas: Carpeta[]; detalles: Detalle[]; totalIn: number; totalOut: number; totalCash: number; ingresosBanco: number; gastosBanco: number; cashCalculado: number | null; diferenciaGastos: number; diferenciaReparto: number; sinClasificar: number; sinFecha: number; diferenciaCash: number | null; diferenciaOut: number; saldoBanco: number | null; diferenciaBanco: number | null; avisos: string[] };
const LOTE = 500;
const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const ORDEN = ['FIJOS','GENERAL','COMIDA','LARA_LUCA','HOGAR','OCIO','VIAJES','VEHÍCULOS','TECNOLOGÍA','ROPA','CAPRICHOS','FUTURO_LYL','AHORRO'];
const clave = (a: number, m: number) => a * 100 + m;
const euros = (n: number) => n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const cents = (n: number) => Math.round(n * 100);
const fechaValida = (s: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));

// ============================================================
// SECCION 2. LECTURA COMPLETA Y PAGINADA
// Si falla cualquier pagina se cancela toda la validacion.
// ============================================================
async function leerTodo<T>(tabla: 'carpetas' | 'gastos_oficiales', columnas: string): Promise<T[]> {
  const resultado: T[] = [];
  for (let inicio = 0; ; inicio += LOTE) {
    const { data, error } = await supabase.from(tabla).select(columnas).order('id', { ascending: true }).range(inicio, inicio + LOTE - 1);
    if (error) throw new Error(`Error leyendo ${tabla}: ${error.message}`);
    const lote = (data ?? []) as unknown as T[];
    resultado.push(...lote);
    if (lote.length < LOTE) break;
  }
  return resultado;
}

// ============================================================
// SECCION 3. VALIDACION DEL HISTORICO Y MOVIMIENTOS OFICIALES
// fecha_valor manda. INGRESO comprueba IN, no se suma a OUT.
// CASH esperado se calcula desde el CASH guardado del mes anterior.
// En el primer mes se utiliza CASH anterior = 0 por decision del usuario.
// ============================================================
function validar(carpetas: Carpeta[], oficiales: Oficial[]): Mes[] {
  const grupos = new Map<number, Carpeta[]>();
  for (const c of carpetas) {
    const k = clave(c.anio, c.mes);
    grupos.set(k, [...(grupos.get(k) ?? []), c]);
  }
  const movimientos = new Map<number, Oficial[]>();
  for (const o of oficiales) {
    if (!fechaValida(o.fecha_valor)) continue;
    const k = clave(Number(o.fecha_valor!.slice(0, 4)), Number(o.fecha_valor!.slice(5, 7)));
    movimientos.set(k, [...(movimientos.get(k) ?? []), o]);
  }
  const claves = [...grupos.keys()].sort((a, b) => a - b);
  const resultado: Mes[] = [];
  for (const k of claves) {
    const filas = grupos.get(k)!;
    const anio = Math.floor(k / 100), mes = k % 100;
    const anteriores = mes === 1 ? clave(anio - 1, 12) : clave(anio, mes - 1);
    const prev = grupos.get(anteriores) ?? [];
    const porCategoria = new Map(prev.map(c => [c.categoria, c]));
    const mov = movimientos.get(k) ?? [];
    const avisos: string[] = [];
    if (filas.length !== 13 || new Set(filas.map(c => c.categoria)).size !== 13 || ORDEN.some(c => !filas.some(f => f.categoria === c))) avisos.push('Faltan carpetas o hay categorias inesperadas.');
    // El primer mes es el inicio del historico: CASH anterior = 0.
    // Solo se avisa de meses anteriores ausentes o incompletos a partir del segundo mes.
    if (k !== claves[0]) {
      if (!prev.length) avisos.push('Falta el mes anterior: revisar continuidad.');
      else if (prev.length !== 13) avisos.push('El mes anterior no tiene 13 carpetas.');
    }
    const detalles = filas.map(c => {
      const outOficial = mov.filter(o => o.categoria === c.categoria).reduce((s, o) => s + Number(o.importe ?? 0), 0);
      const anterior = porCategoria.get(c.categoria);
      const base = anterior ? Number(anterior.cash) : k === claves[0] ? 0 : null;
      const cashEsperado = base === null ? null : base + Number(c.in_amount) + outOficial;
      return { carpeta: c, outOficial, cashEsperado, diferenciaOut: Number(c.out_amount) - outOficial,
        diferenciaCash: cashEsperado === null ? null : Number(c.cash) - cashEsperado };
    }).sort((a, b) => ORDEN.indexOf(a.carpeta.categoria) - ORDEN.indexOf(b.carpeta.categoria));
    const totalIn = filas.reduce((s, c) => s + Number(c.in_amount), 0);
    const totalOut = filas.reduce((s, c) => s + Number(c.out_amount), 0);
    const totalCash = filas.reduce((s, c) => s + Number(c.cash), 0);
    const ingresosBanco = mov.filter(o => o.categoria === 'INGRESO').reduce((s, o) => s + Number(o.importe ?? 0), 0);
    const gastosBanco = mov.filter(o => o.categoria !== 'INGRESO').reduce((s, o) => s + Number(o.importe ?? 0), 0);
    const sinClasificar = mov.filter(o => !o.categoria || (o.categoria !== 'INGRESO' && !ORDEN.includes(o.categoria))).length;
    const sinFecha = oficiales.filter(o => !fechaValida(o.fecha_valor)).length;
    if (sinClasificar) avisos.push(`${sinClasificar} movimientos sin categoria de carpeta valida.`);
    if (sinFecha) avisos.push(`${sinFecha} movimientos oficiales sin fecha_valor valida (no asignables a un mes).`);
    const diferenciaOut = detalles.reduce((s, d) => s + d.diferenciaOut, 0);
    const diferenciaCash = detalles.every(d => d.diferenciaCash !== null) ? detalles.reduce((s, d) => s + d.diferenciaCash!, 0) : null;
    // saldo_banco es saldo por operacion. Sin orden intradia fiable,
    // no se elige automaticamente un saldo como cierre mensual.
    const saldoBanco = null;
    const diferenciaBanco = null;
    if (cents(diferenciaOut) !== 0) avisos.push('OUT guardado distinto de movimientos oficiales.');
    if (diferenciaCash !== null && cents(diferenciaCash) !== 0) avisos.push('CASH guardado distinto del arrastre esperado.');
    if (cents(ingresosBanco - totalIn) !== 0) avisos.push('Ingresos bancarios y reparto IN no coinciden. Revisar traspasos y periodo.');
    resultado.push({ clave: k, anio, mes, carpetas: filas, detalles, totalIn, totalOut, totalCash,
      ingresosBanco, gastosBanco, cashCalculado: detalles.every(d => d.cashEsperado !== null) ? detalles.reduce((s,d) => s + Number(d.cashEsperado),0) : null, diferenciaGastos: totalOut - gastosBanco, diferenciaReparto: ingresosBanco - totalIn, sinClasificar, sinFecha,
      diferenciaCash, diferenciaOut, saldoBanco, diferenciaBanco, avisos });
  }
  return resultado;
}

// ============================================================
// SECCION 4. ESTADO Y CARGA DE DATOS
// ============================================================
export default function AdminValidacion() {
  const [datos, setDatos] = useState<Mes[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [abiertos, setAbiertos] = useState<number[]>([]);
  const [soloAlertas, setSoloAlertas] = useState(false);
  const [mensaje, setMensaje] = useState('');
  const [guardando, setGuardando] = useState<number | null>(null);
  const bloqueo = useRef(false);
  const cargar = useCallback(async () => {
    setCargando(true); setError(''); setDatos([]);
    try {
      const [carpetas, oficiales] = await Promise.all([
        leerTodo<Carpeta>('carpetas', 'id,anio,mes,categoria,in_amount,out_amount,cash'),
        leerTodo<Oficial>('gastos_oficiales', 'id,fecha_valor,importe,categoria,saldo_banco,estado_revision'),
      ]);
      setDatos(validar(carpetas, oficiales));
    } catch (e) { setError(e instanceof Error ? e.message : 'Error desconocido.'); }
    finally { setCargando(false); }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);
  // ============================================================
  // SECCION 4.1. ACTUALIZACION DIRECTA DEL MES ELEGIDO
  // No es atomica. Ante error, intenta restaurar filas ya escritas.
  // Se descarga respaldo antes de iniciar y se comprueba cada fila.
  // No se modifica IN ni ningun mes posterior.
  // ============================================================
  async function actualizarMes(d: Mes) {
    if (bloqueo.current || cargando) return;
    bloqueo.current = true;
    setGuardando(d.clave); setError(''); setMensaje('');
    const originales: Carpeta[] = [];
    const escritos: number[] = [];
    try {
      // Releer datos reales justo antes de calcular, no confiar en pantalla antigua.
      const [carpetas, oficiales] = await Promise.all([
        leerTodo<Carpeta>('carpetas', 'id,anio,mes,categoria,in_amount,out_amount,cash'),
        leerTodo<Oficial>('gastos_oficiales', 'id,fecha_valor,importe,categoria,saldo_banco,estado_revision'),
      ]);
      const revisado = validar(carpetas, oficiales).find(m => m.clave === d.clave);
      if (!revisado) throw new Error('Mes no encontrado.');
      if (revisado.carpetas.length !== 13 || new Set(revisado.carpetas.map(c => c.categoria)).size !== 13 ||
          ORDEN.some(cat => !revisado.carpetas.some(c => c.categoria === cat)))
        throw new Error('Las 13 carpetas no estan completas.');
      if (revisado.detalles.some(x => x.cashEsperado === null || !Number.isFinite(x.cashEsperado) ||
          !Number.isFinite(Number(x.carpeta.in_amount)) || !Number.isFinite(x.outOficial)))
        throw new Error('No se puede calcular el CASH de todas las carpetas.');
      if (revisado.sinClasificar > 0)
        throw new Error('Hay movimientos del mes sin clasificar. Revisalos antes de guardar.');
      // Guardar respaldo local antes de cualquier escritura.
      originales.push(...revisado.carpetas.map(c => ({...c})));
      const contenido = JSON.stringify({periodo: `${d.anio}-${String(d.mes).padStart(2,'0')}`, carpetas: originales}, null, 2);
      const url = URL.createObjectURL(new Blob([contenido], {type:'application/json'}));
      const enlace = document.createElement('a');
      enlace.href = url; enlace.download = `respaldo_carpetas_${d.anio}_${String(d.mes).padStart(2,'0')}.json`;
      document.body.appendChild(enlace); enlace.click(); enlace.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      if (!window.confirm(`Actualizar SOLO ${MESES[d.mes-1]} ${d.anio}?\n\nSe conservaran los IN y se escribiran OUT y CASH de 13 carpetas.\nCASH calculado: ${euros(revisado.cashCalculado ?? 0)}.\nSe ha preparado una descarga de respaldo.\n\nATENCION: el guardado directo no es una transaccion atomica.`)) {
        setMensaje('Actualizacion cancelada. No se ha escrito nada.'); return;
      }
      for (const detalle of revisado.detalles) {
        const c = detalle.carpeta;
        const nuevoOut = cents(detalle.outOficial) / 100;
        const nuevoCash = cents(detalle.cashEsperado!) / 100;
        const {data, error: fallo} = await supabase.from('carpetas')
          .update({out_amount:nuevoOut,cash:nuevoCash})
          .eq('id', c.id).eq('anio', d.anio).eq('mes', d.mes)
          .eq('in_amount', c.in_amount).eq('out_amount', c.out_amount).eq('cash', c.cash)
          .select('id,in_amount,out_amount,cash');
        if (fallo || data?.length !== 1) throw new Error(`No se pudo guardar ${c.categoria}. Puede haber cambiado otro dato o faltan permisos.`);
        escritos.push(c.id);
        if (cents(Number(data[0].out_amount)) !== cents(nuevoOut) || cents(Number(data[0].cash)) !== cents(nuevoCash))
          throw new Error(`La verificacion de ${c.categoria} no coincide.`);
      }
      await cargar();
      setMensaje(`${MESES[d.mes-1]} ${d.anio}: actualizadas y comprobadas 13 carpetas. IN sin cambios. Los meses posteriores no se han modificado.`);
    } catch (e) {
      let restauradas = 0;
      const fallos: string[] = [];
      // Compensacion de los cambios completados, no equivale a transaccion.
      for (const id of [...escritos].reverse()) {
        const anterior = originales.find(c => c.id === id)!;
        const {data,error:fallo} = await supabase.from('carpetas')
          .update({out_amount:anterior.out_amount,cash:anterior.cash})
          .eq('id',id).eq('anio',anterior.anio).eq('mes',anterior.mes)
          .select('id');
        if (fallo || data?.length !== 1) fallos.push(anterior.categoria);
        else restauradas++;
      }
      await cargar();
      setError(`${e instanceof Error ? e.message : 'Error inesperado.'} Restauradas: ${restauradas}/${escritos.length}. ${fallos.length ? 'URGENTE: revisar manualmente ' + fallos.join(', ') + ' con el respaldo descargado.' : 'Comprueba los datos antes de reintentar.'}`);
    } finally { bloqueo.current = false; setGuardando(null); }
  }
  const visibles = useMemo(() => {const mesesFiltrados = soloAlertas ? datos.filter(d => d.avisos.length > 0): datos;  return [...mesesFiltrados].sort((a, b) => b.clave - a.clave);}, [datos, soloAlertas]);
  const alternar = (k: number) => setAbiertos(a => a.includes(k) ? a.filter(x => x !== k) : [...a, k]);

  // ============================================================
  // SECCION 5. PANTALLA: UNA FILA POR MES Y 13 CARPETAS DESPLEGABLES
  // ============================================================
  return <main style={{ color: '#0f172a', minWidth: 0 }}>
    <h1 style={{ fontSize: 26, fontWeight: 750 }}>Validacion de Carpetas</h1>
    <p style={{ color: '#475569', fontSize: 13 }}>Validación mensual y actualización directa de OUT y CASH. IN manual intacto. Fecha de referencia: fecha_valor.</p>
    <section style={panel}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" style={boton} onClick={() => void cargar()} disabled={cargando}>{cargando ? 'Comprobando...' : 'Volver a comprobar'}</button>
        <label><input type="checkbox" checked={soloAlertas} onChange={e => setSoloAlertas(e.target.checked)} /> Solo meses con avisos</label>
        <strong>{datos.length} meses · {datos.filter(d => d.avisos.length).length} con avisos</strong>

      </div>
    </section>
    {mensaje && <p role='status' style={panel}>{mensaje}</p>}
    {error && <p role="alert" style={{ ...panel, color: '#991b1b', background: '#fee2e2' }}>{error}</p>}
    {!cargando && !error && datos.length === 0 && <p>No hay carpetas registradas.</p>}
    <div style={{ display: 'grid', gap: 9 }}>
      {visibles.map(d => <section key={d.clave} style={panel}>
        <button type="button" onClick={() => alternar(d.clave)} aria-expanded={abiertos.includes(d.clave)}
          style={{ display: 'flex', width: '100%', gap: 10, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', border: 0, background: 'transparent', cursor: 'pointer', textAlign: 'left', color: '#0f172a' }}>
          <strong>{abiertos.includes(d.clave) ? '▼' : '▶'} {MESES[d.mes - 1]} {d.anio}</strong>
          <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(190px,1fr))',gap:8,width:'100%'}}>
            <div style={{...caja,background:'#dcfce7',color:'#14532d'}}>IN CARPETAS: {euros(d.totalIn)}<br/>INGRESOS BANCO: {euros(d.ingresosBanco)}<strong>DIF.: {euros(d.diferenciaReparto)}</strong></div>
            <div style={{...caja,background:'#fee2e2',color:'#7f1d1d'}}>OUT CARPETAS: {euros(d.totalOut)}<br/>GASTOS BANCO: {euros(d.gastosBanco)}<strong>DIF.: {euros(d.diferenciaGastos)}</strong></div>
            <div style={{...caja,background:'#dbeafe',color:'#1e3a8a'}}>CASH ACTUAL: {euros(d.totalCash)}<strong>CASH CALCULADO: {d.cashCalculado === null ? 'No calculable' : euros(d.cashCalculado)}</strong></div>
          </div>
          <strong style={{ color: d.avisos.length ? '#b45309' : '#15803d' }}>{d.avisos.length ? `${d.avisos.length} avisos` : 'Sin avisos'}</strong>
        </button>
        <div style={{display:'flex',justifyContent:'flex-end',marginTop:8}}>
          <button type="button" style={{...boton,background:'#047857'}}
            disabled={cargando || guardando !== null || !!error || d.detalles.length !== 13 || d.cashCalculado === null}
            onClick={() => void actualizarMes(d)}>
            {guardando === d.clave ? 'GUARDANDO...' : 'ACTUALIZAR'}
          </button>
        </div>
        {abiertos.includes(d.clave) && <div style={{ marginTop: 15 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 9, marginBottom: 12 }}>
            <div style={caja}>Ingresos banco (INGRESO)<strong>{euros(d.ingresosBanco)}</strong></div>
            <div style={caja}>Diferencia ingresos - IN<strong>{euros(d.diferenciaReparto)}</strong></div>
            <div style={caja}>Diferencia OUT guardado - oficial<strong>{euros(d.diferenciaOut)}</strong></div>
            <div style={caja}>Diferencia CASH - esperado<strong>{d.diferenciaCash === null ? 'Sin apertura' : euros(d.diferenciaCash)}</strong></div>
            <div style={caja}>Saldo bancario al cierre<strong>Pendiente de validar</strong></div>
          </div>
          {d.avisos.length > 0 && <ul style={{ color: '#92400e', background: '#fffbeb', padding: '12px 12px 12px 30px', borderRadius: 8 }}>{d.avisos.map((a, i) => <li key={i}>{a}</li>)}</ul>}
          <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead><tr style={{ background: '#e2e8f0' }}>{['Carpeta','IN manual','OUT guardado','OUT oficial','Dif. OUT','CASH guardado','CASH esperado','Dif. CASH'].map(t => <th key={t} style={celda}>{t}</th>)}</tr></thead>
            <tbody>{d.detalles.map(x => <tr key={x.carpeta.id} style={{ background: (cents(x.diferenciaOut) || (x.diferenciaCash !== null && cents(x.diferenciaCash))) ? '#fff7ed' : 'white' }}>
              <td style={celda}><strong>{x.carpeta.categoria}</strong></td>
              {[x.carpeta.in_amount,x.carpeta.out_amount,x.outOficial,x.diferenciaOut,x.carpeta.cash,x.cashEsperado,x.diferenciaCash].map((v, i) => <td key={i} style={{ ...celda, textAlign: 'right', whiteSpace: 'nowrap' }}>{v === null ? 'Sin apertura' : euros(Number(v))}</td>)}
            </tr>)}</tbody>
          </table></div>
        </div>}
      </section>)}
    </div>
    <p style={{ fontSize: 12, color: '#64748b' }}>Para julio de 2023 se usa CASH anterior = 0 € como has indicado. El cálculo mostrado usa el CASH guardado del mes anterior, no una cadena simulada. Aviso: diferencias de IN pueden reflejar repartos internos o fechas distintas. El saldo bancario de cierre no se infiere de movimientos sin orden intradia verificable. El boton actualiza solo el mes elegido. Las escrituras directas no son atomicas: conserva el respaldo descargado.</p>
  </main>;
}
// ============================================================
// SECCION 6. ESTILOS REUTILIZABLES
// ============================================================
const panel = { background: 'white', padding: 16, borderRadius: 13, marginBottom: 10, boxShadow: '0 2px 8px rgba(0,0,0,.06)' } as const;
const boton = { border: 0, borderRadius: 9, background: '#2563eb', color: 'white', padding: '10px 14px', fontWeight: 700, cursor: 'pointer' } as const;
const caja = { background: '#f1f5f9', borderRadius: 9, padding: 12, fontSize: 12, display: 'flex', flexDirection: 'column', gap: 7 } as const;
const celda = { padding: '9px 10px', borderBottom: '1px solid #e2e8f0', textAlign: 'left' } as const;
