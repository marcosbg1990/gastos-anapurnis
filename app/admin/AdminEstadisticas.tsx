'use client';

// ============================================================
// SECCIÓN 1. IMPORTACIONES Y TIPOS
// Estadísticas web de movimientos bancarios oficiales, solo lectura.
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis,
  CartesianGrid, Tooltip, ReferenceLine,
} from 'recharts';
import { supabase } from '../../lib/supabase';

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
// Igual que DashboardMensual: suma con signo; devoluciones reducen
// el gasto. INGRESO es la categoría real, en singular.
// ============================================================
const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio',
  'Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const CORTOS = ['ENE','FEB','MAR','ABR','MAY','JUN','JUL','AGO','SEP','OCT','NOV','DIC'];
const TAMANO_PAGINA = 500;
const INGRESO = 'INGRESO';
const SIN_CLASIFICAR = 'SIN CLASIFICAR';
function nombre(valor: string | null): string {
  return valor?.trim() || SIN_CLASIFICAR;
}
function importeVisual(neto: number, categoria: string): number {
  return categoria === INGRESO ? neto : -neto;
}
function dinero(valor: number): string {
  return valor.toLocaleString('es-ES', {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  }) + ' €';
}
function fechaInicio(anio: number) { return `${anio}-01-01`; }
function fechaFin(anio: number) { return `${anio + 1}-01-01`; }
function agrupar(
  movimientos: MovimientoOficial[], campo: 'categoria' | 'subcategoria',
  categoriaContexto?: string,
): Total[] {
  const mapa = new Map<string, { neto: number; cantidad: number }>();
  for (const mov of movimientos) {
    const etiqueta = nombre(mov[campo]);
    const anterior = mapa.get(etiqueta) ?? { neto: 0, cantidad: 0 };
    anterior.neto += Number(mov.importe ?? 0);
    anterior.cantidad++;
    mapa.set(etiqueta, anterior);
  }
  return [...mapa].map(([etiqueta, valor]) => ({ nombre: etiqueta, ...valor }))
    .sort((a, b) => Math.abs(importeVisual(b.neto, categoriaContexto ?? b.nombre)) -
      Math.abs(importeVisual(a.neto, categoriaContexto ?? a.nombre)) ||
      a.nombre.localeCompare(b.nombre, 'es'));
}

export default function AdminEstadisticas() {
  // ============================================================
  // SECCIÓN 3. ESTADOS DE FILTROS Y SELECCIONES
  // ============================================================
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
  // SECCIÓN 4. CATÁLOGO DE CATEGORÍAS ACTIVAS
  // Se añaden también las categorías históricas con movimientos.
  // ============================================================
  useEffect(() => {
    let vigente = true;
    async function cargarCatalogo() {
      const { data, error: fallo } = await supabase.from('categorias_carpetas')
        .select('categoria,orden').eq('activa', true).order('orden');
      if (!vigente) return;
      if (fallo) {
        setErrorCatalogo('No se ha podido consultar el catálogo de categorías.');
        return;
      }
      setCategoriasBD(data ?? []);
    }
    void cargarCatalogo();
    return () => { vigente = false; };
  }, []);

  // ============================================================
  // SECCIÓN 5. CARGA PAGINADA DE TODOS LOS OFICIALES DEL AÑO
  // Filtramos por fecha_valor. No usamos gastos manuales ni carpetas.
  // Si falla una página, no mostramos cifras parciales.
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
            .gte('fecha_valor', fechaInicio(anio))
            .lt('fecha_valor', fechaFin(anio))
            .order('id', { ascending: true })
            .range(inicio, inicio + TAMANO_PAGINA - 1);
          if (fallo) throw fallo;
          const lote = (data ?? []) as MovimientoOficial[];
          acumulados.push(...lote);
          if (lote.length < TAMANO_PAGINA) break;
        }
        if (vigente) setMovimientos(acumulados);
      } catch (fallo) {
        console.error('Error leyendo movimientos oficiales', fallo);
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
  // SECCIÓN 6. TOTALES MENSUALES POR CATEGORÍA Y RESUMEN
  // Balance = ingresos netos - gastos netos, sin duplicar manuales.
  // ============================================================
  const movimientosMes = useMemo(() => movimientos.filter(m =>
    Number(m.fecha_valor?.slice(5, 7)) === mes), [movimientos, mes]);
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
  const maxCategoria = Math.max(1, ...totalesCategorias.map(t =>
    Math.abs(importeVisual(t.neto, t.nombre))));
  const ingresos = totalesCategorias.filter(t => t.nombre === INGRESO)
    .reduce((s, t) => s + t.neto, 0);
  const gastos = totalesCategorias.filter(t => t.nombre !== INGRESO)
    .reduce((s, t) => s - t.neto, 0);
  const balance = ingresos - gastos;

  // ============================================================
  // SECCIÓN 7. DESGLOSE DE SUBCATEGORÍAS Y PORCENTAJES
  // Solo mostramos porcentajes cuando todos son interpretables.
  // ============================================================
  const movimientosCategoria = useMemo(() => movimientosMes.filter(m =>
    nombre(m.categoria) === categoria), [movimientosMes, categoria]);
  const totalesSub = useMemo(() => agrupar(movimientosCategoria, 'subcategoria', categoria),
    [movimientosCategoria, categoria]);
  const totalCategoria = importeVisual(mapaCategorias.get(categoria)?.neto ?? 0, categoria);
  const porcentajesValidos = totalCategoria > 0 &&
    totalesSub.every(s => importeVisual(s.neto, categoria) >= 0);
  const maxSub = Math.max(1, ...totalesSub.map(s =>
    Math.abs(importeVisual(s.neto, categoria))));

  // ============================================================
  // SECCIÓN 8. EVOLUCIÓN DE LA SUBCATEGORÍA DE ENERO A DICIEMBRE
  // Un mes sin movimientos oficiales vale cero, no es saldo CASH.
  // ============================================================
  const evolucion = useMemo(() => CORTOS.map((etiqueta, i) => {
    const neto = movimientos.reduce((suma, m) => {
      if (Number(m.fecha_valor?.slice(5, 7)) !== i + 1 ||
        nombre(m.categoria) !== categoria ||
        nombre(m.subcategoria) !== subcategoria) return suma;
      return suma + Number(m.importe ?? 0);
    }, 0);
    return { mes: etiqueta, total: importeVisual(neto, categoria) };
  }), [movimientos, categoria, subcategoria]);
  const anios = Array.from({ length: 9 }, (_, i) => new Date().getFullYear() - 6 + i);
  if (!anios.includes(anio)) anios.push(anio);
  anios.sort((a, b) => b - a);

  // ============================================================
  // SECCIÓN 9. CABECERA WEB Y SELECTORES DE PERIODO
  // ============================================================
  return (
    <main style={{ width: '100%', minWidth: 0, color: '#0f172a' }}>
      <section style={{ ...panel, display: 'flex', justifyContent: 'space-between',
        alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 750, margin: 0 }}>📊 Estadísticas mensuales</h1>
          <p style={{ color: '#64748b', fontSize: 13, margin: '6px 0 0' }}>
            Movimientos bancarios oficiales · Fecha de valor · Solo consulta
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <label style={etiqueta}>Mes
            <select value={mes} onChange={e => { setMes(Number(e.target.value)); setSubcategoria(''); }} style={selector}>
              {MESES.map((nombreMes, i) => <option key={nombreMes} value={i + 1}>{nombreMes}</option>)}
            </select>
          </label>
          <label style={etiqueta}>Año
            <select value={anio} onChange={e => { setAnio(Number(e.target.value)); setSubcategoria(''); }} style={selector}>
              {anios.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        </div>
      </section>
      {cargando && <p role="status">Cargando movimientos oficiales de {anio}...</p>}
      {errorCatalogo && <p role="alert" style={alerta}>{errorCatalogo}</p>}
      {error && <p role="alert" style={alerta}>{error}</p>}

      {!cargando && !error && <>
        {/* ========================================================
            SECCIÓN 10. INDICADORES DE INGRESOS, GASTOS Y BALANCE
            ======================================================== */}
        <section aria-label="Resumen mensual" style={{ display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 14, marginBottom: 18 }}>
          <div style={{ ...panel, background: '#dcfce7', marginBottom: 0 }}>
            <div style={{ fontSize: 13, color: '#166534' }}>Ingresos netos</div>
            <strong style={{ display: 'block', fontSize: 25, marginTop: 8, overflowWrap: 'anywhere' }}>{dinero(ingresos)}</strong>
          </div>
          <div style={{ ...panel, background: '#fee2e2', marginBottom: 0 }}>
            <div style={{ fontSize: 13, color: '#991b1b' }}>Gastos netos</div>
            <strong style={{ display: 'block', fontSize: 25, marginTop: 8, overflowWrap: 'anywhere' }}>{dinero(gastos)}</strong>
          </div>
          <div style={{ ...panel, background: '#dbeafe', marginBottom: 0 }}>
            <div style={{ fontSize: 13, color: '#1d4ed8' }}>Balance</div>
            <strong style={{ display: 'block', fontSize: 25, marginTop: 8, overflowWrap: 'anywhere' }}>{dinero(balance)}</strong>
          </div>
        </section>
        <p style={{ fontSize: 12, color: '#64748b', margin: '0 0 16px' }}>
          Los importes conservan su signo. Las devoluciones descuentan gasto; no son saldos de Carpetas.
        </p>

        {/* ========================================================
            SECCIÓN 11. DOS COLUMNAS WEB: CATEGORÍAS Y SUBCATEGORÍAS
            Barras relativas al mayor importe neto del grupo.
            ======================================================== */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,340px),1fr))',
          gap: 18, alignItems: 'start', marginBottom: 18 }}>
          <section aria-label="Categorías del mes" style={panel}>
            <h2 style={tituloPanel}>Categorías</h2>
            <p style={subtitulo}>Selecciona una categoría para ver su desglose.</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {nombresCategorias.map(etiqueta => {
                const total = importeVisual(mapaCategorias.get(etiqueta)?.neto ?? 0, etiqueta);
                const elegida = categoria === etiqueta;
                const color = etiqueta === INGRESO ? '#16a34a' : total < 0 ? '#f97316' : '#2563eb';
                return <button key={etiqueta} type="button" aria-pressed={elegida}
                  onClick={() => { setCategoria(etiqueta); setSubcategoria(''); }}
                  style={{ ...tarjeta, background: elegida ? '#dbeafe' : '#f8fafc',
                    border: elegida ? '2px solid #2563eb' : '2px solid #e2e8f0' }}>
                  <div style={fila}><strong style={{ overflowWrap: 'anywhere' }}>{etiqueta}</strong>
                    <strong style={{ whiteSpace: 'nowrap', color: total < 0 ? '#c2410c' : '#0f172a' }}>{dinero(total)}</strong></div>
                  <div style={pista}><div style={{ ...barra, width: `${Math.min(100, Math.abs(total) / maxCategoria * 100)}%`, background: color }} /></div>
                </button>;
              })}
            </div>
          </section>
          <section aria-label="Subcategorías del mes" style={panel}>
            <div style={{ ...fila, marginBottom: 7 }}>
              <h2 style={tituloPanel}>{categoria}</h2>
              <strong style={{ fontSize: 19, whiteSpace: 'nowrap' }}>{dinero(totalCategoria)}</strong>
            </div>
            <p style={subtitulo}>{categoria === INGRESO ? 'Ingresos netos del mes' : 'Gastos netos del mes, devoluciones descontadas'}</p>
            {totalesSub.length === 0 && <p style={{ fontSize: 14, color: '#64748b' }}>
              No hay movimientos oficiales en esta categoría durante el mes seleccionado.
            </p>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {totalesSub.map(sub => {
                const valor = importeVisual(sub.neto, categoria);
                const elegida = subcategoria === sub.nombre;
                const porcentaje = porcentajesValidos ? valor / totalCategoria * 100 : null;
                return <button key={sub.nombre} type="button" aria-pressed={elegida}
                  onClick={() => setSubcategoria(elegida ? '' : sub.nombre)}
                  style={{ ...tarjeta, background: elegida ? '#dbeafe' : '#f8fafc',
                    border: elegida ? '2px solid #2563eb' : '2px solid #e2e8f0' }}>
                  <div style={fila}><strong style={{ overflowWrap: 'anywhere' }}>{sub.nombre}</strong>
                    <strong style={{ whiteSpace: 'nowrap' }}>{dinero(valor)}</strong></div>
                  <div style={pista}><div style={{ ...barra, width: `${Math.min(100, Math.abs(valor) / maxSub * 100)}%`,
                    background: categoria === INGRESO ? '#16a34a' : valor < 0 ? '#f97316' : '#2563eb' }} /></div>
                  <div style={{ textAlign: 'right', fontSize: 12, color: '#64748b', marginTop: 5 }}>
                    {porcentaje === null ? 'Porcentaje no aplicable' : `${porcentaje.toFixed(1)} %`}
                  </div>
                </button>;
              })}
            </div>
            {!porcentajesValidos && totalesSub.length > 0 && <p style={{ fontSize: 12, color: '#64748b' }}>
              Los importes netos negativos o el total no positivo impiden calcular porcentajes interpretables.
            </p>}
          </section>
        </div>

        {/* ========================================================
            SECCIÓN 12. GRÁFICA ANUAL DE LA SUBCATEGORÍA SELECCIONADA
            Enero a diciembre del año elegido.
            ======================================================== */}
        <section style={panel} aria-label="Evolución anual de subcategoría">
          <h2 style={tituloPanel}>📈 Evolución de subcategoría</h2>
          {subcategoria ? <>
            <p style={subtitulo}>{categoria} / {subcategoria} · Enero a diciembre de {anio}</p>
            <div style={{ width: '100%', height: 350, minWidth: 0 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={evolucion} margin={{ top: 8, right: 20, left: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="mes" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} tickFormatter={v => `${v}€`} />
                  <Tooltip formatter={value => [dinero(Number(value ?? 0)), categoria === INGRESO ? 'Ingresos' : 'Gastos']} />
                  <ReferenceLine y={0} stroke="#64748b" />
                  <Line type="monotone" dataKey="total" name="Total neto"
                    stroke={categoria === INGRESO ? '#16a34a' : '#2563eb'}
                    strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </> : <p style={{ fontSize: 14, color: '#64748b' }}>
            Selecciona una subcategoría en la columna derecha para mostrar su evolución anual.
          </p>}
        </section>
      </>}
    </main>
  );
}

// ============================================================
// SECCIÓN 13. ESTILOS REUTILIZABLES
// ============================================================
const panel = { background: '#fff', borderRadius: 16, padding: 20,
  marginBottom: 0, boxShadow: '0 2px 8px rgba(0,0,0,.05)' } as const;
const etiqueta = { display: 'block', fontSize: 13, fontWeight: 700, color: '#334155' } as const;
const selector = { display: 'block', minWidth: 145, minHeight: 42, marginTop: 5,
  padding: 9, border: '1px solid #cbd5e1', borderRadius: 10,
  background: '#f8fafc', color: '#0f172a', fontSize: 15 } as const;
const tituloPanel = { fontSize: 20, fontWeight: 750, margin: 0 } as const;
const subtitulo = { fontSize: 13, color: '#64748b', margin: '8px 0 15px' } as const;
const tarjeta = { width: '100%', padding: '12px 14px', borderRadius: 12,
  boxSizing: 'border-box', textAlign: 'left', cursor: 'pointer', color: '#0f172a' } as const;
const fila = { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between',
  flexWrap: 'wrap', gap: 8 } as const;
const pista = { height: 10, background: '#e2e8f0', borderRadius: 999,
  overflow: 'hidden', marginTop: 10 } as const;
const barra = { height: '100%', borderRadius: 999 } as const;
const alerta = { background: '#fee2e2', color: '#991b1b',
  padding: 12, borderRadius: 10, marginBottom: 12 } as const;
