'use client';

// ============================================================
// SECCIÓN 1. IMPORTACIONES Y TIPOS
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine } from 'recharts';
import { supabase } from '../lib/supabase';

type MovimientoOficial = {
  id: number;
  fecha_valor: string | null;
  importe: number | null;
  categoria: string | null;
  subcategoria: string | null;
};
type CategoriaBD = { categoria: string; orden: number | null };
type Total = { nombre: string; neto: number; cantidad: number };

// ============================================================
// SECCIÓN 2. CONSTANTES Y FUNCIONES DE CÁLCULO
// Los importes se suman CON SIGNO. Para gastos, el valor mostrado
// es -suma(importe): gasto positivo, devolución que excede gasto
// negativa. Para INGRESO, se muestra suma(importe).
// ============================================================
const MESES = ['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'];
const CORTOS = ['ENE','FEB','MAR','ABR','MAY','JUN','JUL','AGO','SEP','OCT','NOV','DIC'];
const TAMANO_PAGINA = 500;
const INGRESO = 'INGRESO'; // Nombre real documentado en Supabase/código, no INGRESOS.
function importeVisual(neto: number, categoria: string): number {
  return categoria === INGRESO ? neto : -neto;
}
function dinero(valor: number): string {
  return valor.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
}
function fechaInicio(anio: number) { return `${anio}-01-01`; }
function fechaFin(anio: number) { return `${anio + 1}-01-01`; }
function agrupar(movimientos: MovimientoOficial[], campo: 'categoria' | 'subcategoria', categoriaContexto?: string): Total[] {
  const mapa = new Map<string, { neto: number; cantidad: number }>();
  for (const mov of movimientos) {
    const nombre = (mov[campo] || 'SIN CLASIFICAR').trim() || 'SIN CLASIFICAR';
    const anterior = mapa.get(nombre) ?? { neto: 0, cantidad: 0 };
    anterior.neto += Number(mov.importe ?? 0);
    anterior.cantidad++;
    mapa.set(nombre, anterior);
  }
  return [...mapa].map(([nombre, valor]) => ({ nombre, ...valor }))
    .sort((a, b) => Math.abs(importeVisual(b.neto, categoriaContexto ?? b.nombre)) - Math.abs(importeVisual(a.neto, categoriaContexto ?? a.nombre)) || a.nombre.localeCompare(b.nombre, 'es'));
}

// ============================================================
// SECCIÓN 3. ESTADOS Y SELECCIONES INICIALES
// ============================================================
export default function DashboardMensual() {
  const [mes, setMes] = useState(() => new Date().getMonth() + 1);
  const [anio, setAnio] = useState(() => new Date().getFullYear());
  const [categoria, setCategoria] = useState(INGRESO);
  const [subcategoria, setSubcategoria] = useState('');
  const [categoriasBD, setCategoriasBD] = useState<CategoriaBD[]>([]);
  const [movimientos, setMovimientos] = useState<MovimientoOficial[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [errorCatalogo, setErrorCatalogo] = useState('');

  // ============================================================
  // SECCIÓN 4. CATÁLOGOS DE CATEGORÍAS DESDE SUPABASE
  // Se muestran categorías activas y categorías históricas con datos.
  // ============================================================
  useEffect(() => {
    let vigente = true;
    async function cargarCatalogos() {
      const cats = await supabase.from('categorias_carpetas')
        .select('categoria,orden').eq('activa', true).order('orden');
      if (!vigente) return;
      if (cats.error) {
        setErrorCatalogo('No se ha podido consultar el catálogo de categorías.');
        return;
      }
      setCategoriasBD(cats.data ?? []);
    }
    void cargarCatalogos();
    return () => { vigente = false; };
  }, []);

  // ============================================================
  // SECCIÓN 5. CARGA PAGINADA DE TODOS LOS OFICIALES DEL AÑO
  // Filtro en servidor por fecha_valor; bloques de 500 para evitar
  // límites de 1000 registros. Si una página falla, no se publican
  // resultados parciales. No se consulta gastos ni carpetas.
  // ============================================================
  useEffect(() => {
    let vigente = true;
    async function cargarAnio() {
      setCargando(true);
      setError('');
      setMovimientos([]);
      try {
        const acumulados: MovimientoOficial[] = [];
        for (let inicio = 0; ; inicio += TAMANO_PAGINA) {
          const { data, error: fallo } = await supabase.from('gastos_oficiales')
            .select('id,fecha_valor,importe,categoria,subcategoria')
            .gte('fecha_valor', fechaInicio(anio)).lt('fecha_valor', fechaFin(anio))
            .order('id', { ascending: true }).range(inicio, inicio + TAMANO_PAGINA - 1);
          if (fallo) throw fallo;
          const lote = (data ?? []) as MovimientoOficial[];
          acumulados.push(...lote);
          if (lote.length < TAMANO_PAGINA) break;
        }
        if (vigente) setMovimientos(acumulados);
      } catch (fallo) {
        console.error('Error leyendo gastos oficiales', fallo);
        if (vigente) {
          setMovimientos([]);
          setError('No se ha podido leer el año completo. No se muestran cifras parciales.');
        }
      } finally {
        if (vigente) setCargando(false);
      }
    }
    void cargarAnio();
    return () => { vigente = false; };
  }, [anio]);

  // ============================================================
  // SECCIÓN 6. TOTALES MENSUALES POR CATEGORÍA
  // ============================================================
  const movimientosMes = useMemo(() => movimientos.filter(m => Number(m.fecha_valor?.slice(5, 7)) === mes), [movimientos, mes]);
  const totalesCategorias = useMemo(() => agrupar(movimientosMes, 'categoria'), [movimientosMes]);
  const mapaCategorias = useMemo(() => new Map(totalesCategorias.map(c => [c.nombre, c])), [totalesCategorias]);
  const nombresCategorias = useMemo(() => {
    const activos = categoriasBD.map(c => c.categoria);
    const historicos = totalesCategorias.map(c => c.nombre);
    return [...new Set([INGRESO, ...activos, ...historicos])].sort((a, b) => {
      if (a === INGRESO) return -1;
      if (b === INGRESO) return 1;
      const ordenA = categoriasBD.find(c => c.categoria === a)?.orden ?? 999;
      const ordenB = categoriasBD.find(c => c.categoria === b)?.orden ?? 999;
      return ordenA - ordenB || a.localeCompare(b, 'es');
    });
  }, [categoriasBD, totalesCategorias]);
  const maxCategoria = Math.max(1, ...totalesCategorias.map(t => Math.abs(importeVisual(t.neto, t.nombre))));

  // ============================================================
  // SECCIÓN 7. DESGLOSE DE SUBCATEGORÍAS
  // El total de la categoría es la suma firmada de sus movimientos.
  // Los porcentajes solo se muestran si son interpretables:
  // total > 0 y todas las subcategorías >= 0.
  // ============================================================
  const movimientosCategoria = useMemo(() => movimientosMes.filter(m => (m.categoria || 'SIN CLASIFICAR') === categoria), [movimientosMes, categoria]);
  const totalesSub = useMemo(() => agrupar(movimientosCategoria, 'subcategoria', categoria), [movimientosCategoria, categoria]);
  const totalCategoria = importeVisual(mapaCategorias.get(categoria)?.neto ?? 0, categoria);
  const porcentajesValidos = totalCategoria > 0 && totalesSub.every(s => importeVisual(s.neto, categoria) >= 0);
  const maxSub = Math.max(1, ...totalesSub.map(s => Math.abs(importeVisual(s.neto, categoria))));

  // ============================================================
  // SECCIÓN 8. EVOLUCIÓN DE SUBCATEGORÍA DURANTE EL AÑO
  // Meses sin movimientos = 0; signo neto conservado.
  // ============================================================
  const evolucion = useMemo(() => CORTOS.map((nombre, i) => {
    const neto = movimientos.reduce((suma, m) => {
      if (Number(m.fecha_valor?.slice(5, 7)) !== i + 1 ||
          (m.categoria || 'SIN CLASIFICAR') !== categoria ||
          (m.subcategoria || 'SIN CLASIFICAR') !== subcategoria) return suma;
      return suma + Number(m.importe ?? 0);
    }, 0);
    return { mes: nombre, total: importeVisual(neto, categoria) };
  }), [movimientos, categoria, subcategoria]);
  const anios = Array.from({ length: 9 }, (_, i) => new Date().getFullYear() - 6 + i);
  if (!anios.includes(anio)) anios.push(anio);
  anios.sort((a, b) => b - a);

  // ============================================================
  // SECCIÓN 9. FILTROS MES Y AÑO
  // ============================================================
  return (
    <main style={{ maxWidth: 680, margin: '0 auto', width: '100%' }}>
      <section style={panelStyle}>
        <h2 style={{ fontSize: 20, fontWeight: 750, margin: '0 0 10px' }}>📊 Info mensual</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 9 }}>
          <select aria-label="Mes" value={mes} onChange={e => { setMes(Number(e.target.value)); setSubcategoria(''); }} style={selectStyle}>
            {MESES.map((nombre, i) => <option key={nombre} value={i + 1}>{nombre}</option>)}
          </select>
          <select aria-label="Año" value={anio} onChange={e => { setAnio(Number(e.target.value)); setSubcategoria(''); }} style={selectStyle}>
            {anios.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
        <p style={{ color: '#64748b', fontSize: 12, margin: '9px 0 0' }}>Solo movimientos bancarios oficiales · Fecha de valor</p>
      </section>
      {cargando && <p role="status">Cargando todos los movimientos oficiales de {anio}...</p>}
      {errorCatalogo && <p role="alert" style={{ color: '#991b1b', background: '#fee2e2', borderRadius: 10, padding: 10 }}>{errorCatalogo}</p>}
      {error && <p role="alert" style={{ color: '#991b1b', background: '#fee2e2', borderRadius: 10, padding: 10 }}>{error}</p>}
      {!cargando && !error && <>
        {/* ======================================================
            SECCIÓN 10. LISTA INTERACTIVA DE CATEGORÍAS
            Barras relativas al mayor importe mensual, NO al cash.
            ====================================================== */}
        <section aria-label="Totales por categoría" style={{ display: 'flex', flexDirection: 'column', gap: 7, marginBottom: 14 }}>
          {nombresCategorias.map(nombre => {
            const total = importeVisual(mapaCategorias.get(nombre)?.neto ?? 0, nombre);
            const seleccionado = categoria === nombre;
            const color = nombre === INGRESO ? '#16a34a' : total < 0 ? '#f97316' : '#2563eb';
            return <button key={nombre} type="button" aria-pressed={seleccionado}
              onClick={() => { setCategoria(nombre); setSubcategoria(''); }}
              style={{ ...tarjetaStyle, background: seleccionado ? '#dbeafe' : '#fff', border: seleccionado ? '2px solid #2563eb' : '2px solid transparent', textAlign: 'left', cursor: 'pointer' }}>
              <div style={filaStyle}><strong style={{ overflowWrap: 'anywhere' }}>{nombre}</strong><strong style={{ whiteSpace: 'nowrap', color: total < 0 ? '#c2410c' : '#0f172a' }}>{dinero(total)}</strong></div>
              <div style={pistaStyle}><div style={{ ...barraStyle, width: `${Math.min(100, Math.abs(total) / maxCategoria * 100)}%`, background: color }} /></div>
            </button>;
          })}
        </section>

        {/* ======================================================
            SECCIÓN 11. SUBCATEGORÍAS DE LA CATEGORÍA SELECCIONADA
            ====================================================== */}
        <section aria-label="Subcategorías" style={panelStyle}>
          <div style={{ ...filaStyle, alignItems: 'baseline', marginBottom: 10 }}>
            <h3 style={{ fontSize: 17, margin: 0, overflowWrap: 'anywhere' }}>{categoria}</h3>
            <strong style={{ fontSize: 19, whiteSpace: 'nowrap' }}>{dinero(totalCategoria)}</strong>
          </div>
          <div style={{ fontSize: 12, color: '#64748b', marginBottom: 10 }}>{categoria === INGRESO ? 'Ingresos netos del mes' : 'Gastos netos del mes (devoluciones descontadas)'}</div>
          {totalesSub.length === 0 && <p style={{ fontSize: 14, color: '#64748b' }}>No hay movimientos oficiales en esta categoría durante el mes seleccionado.</p>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            {totalesSub.map(sub => {
              const valor = importeVisual(sub.neto, categoria);
              const elegido = subcategoria === sub.nombre;
              const porcentaje = porcentajesValidos ? valor / totalCategoria * 100 : null;
              return <button key={sub.nombre} type="button" aria-pressed={elegido}
                onClick={() => setSubcategoria(elegido ? '' : sub.nombre)}
                style={{ ...tarjetaStyle, background: elegido ? '#dbeafe' : '#f8fafc', border: elegido ? '1px solid #2563eb' : '1px solid #e2e8f0', cursor: 'pointer', textAlign: 'left' }}>
                <div style={filaStyle}><strong style={{ overflowWrap: 'anywhere', fontSize: 14 }}>{sub.nombre}</strong><strong style={{ whiteSpace: 'nowrap', fontSize: 14 }}>{dinero(valor)}</strong></div>
                <div style={pistaStyle}><div style={{ ...barraStyle, width: `${Math.min(100, Math.abs(valor) / maxSub * 100)}%`, background: categoria === INGRESO ? '#16a34a' : valor < 0 ? '#f97316' : '#2563eb' }} /></div>
                <div style={{ textAlign: 'right', fontSize: 12, color: '#64748b', marginTop: 3 }}>{porcentaje === null ? 'Porcentaje no aplicable' : `${porcentaje.toFixed(1)} %`}</div>
              </button>;
            })}
          </div>
          {!porcentajesValidos && totalesSub.length > 0 && <p style={{ fontSize: 12, color: '#64748b' }}>Hay importes netos negativos o un total no positivo; se omiten porcentajes para evitar interpretaciones engañosas.</p>}
        </section>

        {/* ======================================================
            SECCIÓN 12. GRÁFICA DE LA SUBCATEGORÍA SELECCIONADA
            ====================================================== */}
        {subcategoria && <section style={panelStyle} aria-label={`Evolución de ${subcategoria}`}>
          <h3 style={{ margin: '0 0 5px', fontSize: 17 }}>📈 Evolución de {subcategoria}</h3>
          <p style={{ fontSize: 12, color: '#64748b', margin: '0 0 12px' }}>Enero a diciembre de {anio} · {categoria === INGRESO ? 'Ingresos netos' : 'Gastos netos'}</p>
          <div style={{ width: '100%', height: 270, minWidth: 0 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={evolucion} margin={{ top: 8, right: 8, left: -22, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="mes" tick={{ fontSize: 10 }} interval={1} />
                <YAxis tick={{ fontSize: 10 }} tickFormatter={v => `${v}€`} />
                <Tooltip formatter={value => [dinero(Number(value ?? 0)), categoria === INGRESO ? 'Ingresos' : 'Gastos']} />
                <ReferenceLine y={0} stroke="#64748b" />
                <Line type="monotone" dataKey="total" name="Total neto" stroke={categoria === INGRESO ? '#16a34a' : '#2563eb'} strokeWidth={3} dot={{ r: 3 }} activeDot={{ r: 5 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>}
      </>}
    </main>
  );
}

// ============================================================
// SECCIÓN 13. ESTILOS REUTILIZABLES
// ============================================================
const panelStyle = { background: '#fff', borderRadius: 16, padding: 13, marginBottom: 13, boxShadow: '0 2px 8px rgba(0,0,0,.05)' } as const;
const selectStyle = { width: '100%', minWidth: 0, boxSizing: 'border-box', minHeight: 44, padding: 9, border: '1px solid #cbd5e1', borderRadius: 10, fontSize: 15, color: '#0f172a', background: '#f8fafc' } as const;
const tarjetaStyle = { width: '100%', boxSizing: 'border-box', padding: '11px 12px', borderRadius: 13, fontSize: 15, color: '#0f172a' } as const;
const filaStyle = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 } as const;
const pistaStyle = { width: '100%', height: 9, borderRadius: 999, overflow: 'hidden', background: '#e2e8f0', marginTop: 8 } as const;
const barraStyle = { height: '100%', borderRadius: 999 } as const;
