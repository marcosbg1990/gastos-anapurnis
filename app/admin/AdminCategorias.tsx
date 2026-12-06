'use client';

// ============================================================
// SECCIÓN 1. IMPORTACIONES Y TIPOS
// Panel de consulta web. No escribe en Supabase.
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer, LineChart, Line, CartesianGrid,
  XAxis, YAxis, Tooltip, ReferenceLine,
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
  }, [anio, mes]);

  // ============================================================
  // SECCIÓN 6. CARPETAS DEL MES Y TOTALES GUARDADOS
  // Los totales NO incluyen presupuestos del mes siguiente.
  // ============================================================
  const carpetasMes = useMemo(() => filas
    .filter(c => Number(c.anio) === anio && Number(c.mes) === mes)
    .sort((a, b) => posicionOrden(a.categoria) - posicionOrden(b.categoria) ||
      a.categoria.localeCompare(b.categoria, 'es')), [filas, anio, mes]);
  const totales = useMemo(() => carpetasMes.reduce((acc, c) => ({
    IN: acc.IN + numeroSeguro(c.in_amount),
    OUT: acc.OUT + numeroSeguro(c.out_amount),
    CASH: acc.CASH + numeroSeguro(c.cash),
  }), { IN: 0, OUT: 0, CASH: 0 }), [carpetasMes]);
  const actual = carpetasMes.find(c => c.categoria === seleccionada) ?? null;
  const opcionesAnios = Array.from(new Set([
    anio, new Date().getFullYear(),
    ...Array.from({ length: 9 }, (_, i) => new Date().getFullYear() - 7 + i),
  ])).sort((a, b) => b - a);

  // ============================================================
  // SECCIÓN 7. EVOLUCIÓN DE 12 MESES DE LA CARPETA SELECCIONADA
  // Ausencia de registro = null. No inventar CASH igual a cero.
  // ============================================================
  const evolucion = useMemo<Serie[]>(() => {
    if (!actual) return [];
    const mapa = new Map(filas
      .filter(c => c.categoria === actual.categoria)
      .map(c => [clave(Number(c.anio), Number(c.mes)), c]));
    return periodosUltimos12(anio, mes).map(p => {
      const fila = mapa.get(clave(p.anio, p.mes));
      return {
        mes: `${String(p.mes).padStart(2, '0')}/${String(p.anio).slice(-2)}`,
        IN: fila ? numeroSeguro(fila.in_amount) : null,
        OUT: fila ? numeroSeguro(fila.out_amount) : null,
        CASH: fila ? numeroSeguro(fila.cash) : null,
      };
    });
  }, [filas, actual, anio, mes]);

  // ============================================================
  // SECCIÓN 8. VARIACIÓN CASH RESPECTO AL MES ANTERIOR
  // Solo se muestra si existen ambos meses en Supabase.
  // ============================================================
  const variacion = useMemo(() => {
    if (!actual) return null;
    const anterior = periodoAnterior(anio, mes);
    const fila = filas.find(c => c.categoria === actual.categoria &&
      Number(c.anio) === anterior.anio && Number(c.mes) === anterior.mes);
    return fila ? numeroSeguro(actual.cash) - numeroSeguro(fila.cash) : null;
  }, [filas, actual, anio, mes]);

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
            <div style={{ fontSize: 13 }}>SALDO TOTAL CASH</div>
            <strong style={{ display: 'block', fontSize: 27, marginTop: 8,
              overflowWrap: 'anywhere' }}>{moneda(totales.CASH)}</strong>
          </div>
          <div style={{ ...panel, marginBottom: 0, background: '#dcfce7' }}>
            <div style={{ fontSize: 13, color: '#166534' }}>IN del mes</div>
            <strong style={{ display: 'block', fontSize: 25, marginTop: 8,
              overflowWrap: 'anywhere' }}>{moneda(totales.IN)}</strong>
          </div>
          <div style={{ ...panel, marginBottom: 0, background: '#fee2e2' }}>
            <div style={{ fontSize: 13, color: '#991b1b' }}>OUT del mes</div>
            <strong style={{ display: 'block', fontSize: 25, marginTop: 8,
              overflowWrap: 'anywhere' }}>{moneda(totales.OUT)}</strong>
          </div>
        </section>
        <p style={{ fontSize: 12, color: '#64748b', marginBottom: 18 }}>
          CASH registrado en Carpetas; no implica conciliación con el banco.
        </p>

        {/* ========================================================
            SECCIÓN 11. CUADRÍCULA DE TARJETAS (OPCIÓN B)
            3-4 columnas en escritorio, adaptable a menor anchura.
            Cada tarjeta muestra CASH y su nivel respecto al máximo.
            ======================================================== */}
        <h2 style={{ fontSize: 20, margin: '0 0 12px' }}>Carpetas del mes</h2>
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
            SECCIÓN 12. DETALLE DE LA CARPETA SELECCIONADA
            Incluye IN, OUT, CASH y variación del CASH.
            ======================================================== */}
        {actual ? <section style={panel}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
            <h2 style={{ fontSize: 21, margin: 0 }}>📁 Detalle: {actual.categoria}</h2>
            <button type="button" onClick={() => setSeleccionada(null)} style={botonCerrar}>
              Cerrar detalle
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))',
            gap: 12 }}>
            {(['IN','OUT','CASH'] as Metrica[]).map(tipo => (
              <div key={tipo} style={{ borderRadius: 12, padding: 15,
                background: tipo === 'IN' ? '#dcfce7' : tipo === 'OUT' ? '#fee2e2' : '#dbeafe' }}>
                <div style={{ fontSize: 13, color: '#334155' }}>{tipo}</div>
                <strong style={{ display: 'block', fontSize: 20, marginTop: 6,
                  overflowWrap: 'anywhere' }}>{moneda(numeroSeguro(
                    tipo === 'IN' ? actual.in_amount : tipo === 'OUT' ? actual.out_amount : actual.cash
                  ))}</strong>
              </div>
            ))}
          </div>
          <p style={{ fontSize: 14, color: '#475569', marginTop: 16 }}>
            Variación CASH respecto al mes anterior:{' '}
            <strong style={{ color: variacion === null ? '#475569' :
              variacion < 0 ? '#b91c1c' : '#15803d' }}>
              {variacion === null ? 'Sin dato del mes anterior' :
                `${variacion > 0 ? '+' : ''}${moneda(variacion)}`}
            </strong>
          </p>

          {/* ======================================================
              SECCIÓN 13. GRÁFICA DE LOS ÚLTIMOS 12 MESES
              IN / OUT / CASH activables individualmente.
              ====================================================== */}
          <h3 style={{ fontSize: 18, margin: '25px 0 10px' }}>Evolución de los últimos 12 meses</h3>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
            {(['IN','OUT','CASH'] as Metrica[]).map(tipo => (
              <button key={tipo} type="button" aria-pressed={visibles[tipo]}
                onClick={() => setVisibles(prev => ({ ...prev, [tipo]: !prev[tipo] }))}
                style={{ border: `1px solid ${COLORES[tipo]}`, borderRadius: 9,
                  padding: '9px 17px', fontWeight: 700, cursor: 'pointer',
                  background: visibles[tipo] ? COLORES[tipo] : '#fff',
                  color: visibles[tipo] ? '#fff' : COLORES[tipo] }}>
                {tipo}
              </button>
            ))}
          </div>
          <div style={{ width: '100%', height: 370, minWidth: 0 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={evolucion} margin={{ top: 10, right: 24, bottom: 4, left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="mes" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} tickFormatter={valor => `${valor}€`} />
                <Tooltip formatter={valor => valor == null ? 'Sin datos' : moneda(Number(valor))} />
                <ReferenceLine y={0} stroke="#64748b" />
                {(['IN','OUT','CASH'] as Metrica[]).filter(tipo => visibles[tipo]).map(tipo => (
                  <Line key={tipo} type="monotone" dataKey={tipo} name={tipo}
                    stroke={COLORES[tipo]} strokeWidth={tipo === 'CASH' ? 3.5 : 2.5}
                    dot={{ r: 3 }} activeDot={{ r: 5 }} connectNulls={false} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p style={{ fontSize: 12, color: '#64748b', marginBottom: 0 }}>
            Los meses sin registro no se consideran saldo cero.
          </p>
        </section> : <section style={{ ...panel, color: '#64748b', fontSize: 14 }}>
          Selecciona una tarjeta para ver su detalle y evolución.
        </section>}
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
const botonCerrar = {
  padding: '9px 14px', borderRadius: 9, border: '1px solid #cbd5e1',
  background: '#f8fafc', color: '#334155', cursor: 'pointer',
} as const;
