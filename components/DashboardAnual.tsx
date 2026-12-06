'use client';

// ============================================================
// SECCIÓN 1. IMPORTACIONES Y TIPOS
// Pantalla INFO ANUAL: consulta de Carpetas, sin escrituras.
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer, LineChart, Line, CartesianGrid,
  XAxis, YAxis, Tooltip, ReferenceLine,
} from 'recharts';
import { supabase } from '../lib/supabase';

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
// SECCIÓN 2. CONFIGURACIÓN DE CARPETAS Y MÁXIMOS EXISTENTES
// Mantener estos valores sincronizados con CarpetaCard.tsx.
// No se inventan máximos para categorías desconocidas.
// ============================================================
const MAXIMOS: Record<string, number> = {
  FIJOS: 1500,
  GENERAL: 1000,
  COMIDA: 700,
  LARA_LUCA: 1000,
  HOGAR: 7000,
  OCIO: 300,
  VIAJES: 5000,
  VEHÍCULOS: 40000,
  TECNOLOGÍA: 1500,
  ROPA: 300,
  CAPRICHOS: 200,
  FUTURO_LYL: 5000,
  AHORRO: 10000,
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
// SECCIÓN 3. FUNCIONES AUXILIARES DE FECHA Y FORMATO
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
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : 0;
}
function colorNivel(cash: number, porcentaje: number): string {
  if (cash < 0) return '#dc2626';
  if (porcentaje < 20) return '#f97316';
  if (porcentaje > 90) return '#16a34a';
  return '#2563eb';
}
function posicionOrden(categoria: string): number {
  const indice = ORDEN.indexOf(categoria);
  return indice === -1 ? 999 : indice;
}

export default function DashboardAnual() {
  // ============================================================
  // SECCIÓN 4. ESTADOS DE FILTROS, SELECCIÓN Y GRÁFICA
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
  // SECCIÓN 5. CARGA DE CARPETAS Y HISTÓRICO DE 12 MESES
  // Solo lee carpetas. Paginación para evitar recortes silenciosos.
  // Los datos anteriores al periodo se limitan al primer mes
  // de la ventana, y se incluye el mes anterior para la variación.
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
        console.error('Error leyendo carpetas', fallo);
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
  // SECCIÓN 6. CARPETAS DEL MES Y TOTALES GENERALES
  // Se suman exclusivamente filas del mes seleccionado.
  // No se añade presupuesto del mes siguiente.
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
  // SECCIÓN 7. EVOLUCIÓN EXACTA DE 12 MESES
  // Si falta una fila histórica, sus valores son null, no cero.
  // Evitamos inventar un saldo CASH inexistente.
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
  // SECCIÓN 8. VARIACIÓN DEL CASH RESPECTO AL MES ANTERIOR
  // Solo calculable si existe una fila para ambos meses.
  // ============================================================
  const variacion = useMemo(() => {
    if (!actual) return null;
    const anterior = periodoAnterior(anio, mes);
    const fila = filas.find(c => c.categoria === actual.categoria &&
      Number(c.anio) === anterior.anio && Number(c.mes) === anterior.mes);
    return fila ? numeroSeguro(actual.cash) - numeroSeguro(fila.cash) : null;
  }, [filas, actual, anio, mes]);

  // ============================================================
  // SECCIÓN 9. FILTROS Y TARJETA DE SALDO TOTAL
  // ============================================================
  return (
    <main style={{ width: '100%', maxWidth: 680, margin: '0 auto' }}>
      <section style={panel}>
        <h2 style={{ fontSize: 20, fontWeight: 750, margin: '0 0 10px' }}>📁 Info anual · Carpetas</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 8 }}>
          <select aria-label="Mes" value={mes} style={selector} onChange={e => { setMes(Number(e.target.value)); setSeleccionada(null); }}>
            {MESES.map((nombre, i) => <option key={nombre} value={i + 1}>{nombre}</option>)}
          </select>
          <select aria-label="Año" value={anio} style={selector} onChange={e => { setAnio(Number(e.target.value)); setSeleccionada(null); }}>
            {opcionesAnios.map(valor => <option key={valor} value={valor}>{valor}</option>)}
          </select>
        </div>
        <p style={{ fontSize: 12, color: '#64748b', margin: '8px 0 0' }}>Valores guardados en Carpetas, sin presupuestos futuros.</p>
      </section>
      {cargando && <p role="status">Cargando Carpetas...</p>}
      {error && <p role="alert" style={{ ...panel, color: '#991b1b', background: '#fee2e2' }}>{error}</p>}
      {!cargando && !error && carpetasMes.length === 0 && <p style={panel}>No hay Carpetas registradas para este mes.</p>}
      {!cargando && !error && carpetasMes.length > 0 && <>
        <section style={{ ...panel, background: 'linear-gradient(135deg,#0b2345,#2563eb)', color: '#fff' }}>
          <div style={{ fontSize: 13, opacity: .9 }}>SALDO TOTAL DE CARPETAS</div>
          <strong style={{ display: 'block', fontSize: 31, margin: '6px 0 12px', overflowWrap: 'anywhere' }}>{moneda(totales.CASH)}</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 8 }}>
            <div style={{ background: 'rgba(255,255,255,.13)', borderRadius: 10, padding: 9 }}>
              <div style={{ fontSize: 12 }}>IN del mes</div><strong>{moneda(totales.IN)}</strong>
            </div>
            <div style={{ background: 'rgba(255,255,255,.13)', borderRadius: 10, padding: 9 }}>
              <div style={{ fontSize: 12 }}>OUT del mes</div><strong>{moneda(totales.OUT)}</strong>
            </div>
          </div>
          <p style={{ fontSize: 11, opacity: .85, margin: '10px 0 0' }}>Saldo registrado en Carpetas; no implica conciliación bancaria.</p>
        </section>

        {/* ======================================================
            SECCIÓN 10. LISTADO VERTICAL DE CARPETAS Y LLENADO
            ====================================================== */}
        <section aria-label="Carpetas del mes" style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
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
                style={{ ...tarjeta, background: seleccionado ? '#dbeafe' : '#fff', border: seleccionado ? '2px solid #2563eb' : '2px solid transparent' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
                  <strong style={{ fontSize: 15, overflowWrap: 'anywhere' }}>📁 {c.categoria}</strong>
                  <strong style={{ fontSize: 18, whiteSpace: 'nowrap', color: cash < 0 ? '#b91c1c' : '#0f172a' }}>{moneda(cash)}</strong>
                </div>
                <div style={{ height: 11, borderRadius: 999, background: '#e2e8f0', overflow: 'hidden', marginTop: 9 }}>
                  <div style={{ width: `${porcentaje === null ? 0 : Math.max(0, Math.min(100, porcentaje))}%`, height: '100%', borderRadius: 999, background: color }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 6, fontSize: 12, color: '#475569' }}>
                  <span>{porcentaje === null ? 'Máximo no definido' : `${porcentajeTexto(porcentaje)} del máximo`}</span>
                  <span>{porcentaje === null ? '' : cash > maximo ? `Superado: ${moneda(cash - maximo)}` : `Faltan: ${moneda(maximo - cash)}`}</span>
                </div>
              </button>
            );
          })}
        </section>

        {/* ======================================================
            SECCIÓN 11. DETALLE DE CARPETA Y VARIACIÓN MENSUAL
            ====================================================== */}
        {actual && <section style={panel}>
          <h3 style={{ fontSize: 18, margin: '0 0 12px' }}>📁 {actual.categoria}</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 7 }}>
            {(['IN', 'OUT', 'CASH'] as Metrica[]).map(tipo => (
              <div key={tipo} style={{ background: tipo === 'IN' ? '#dcfce7' : tipo === 'OUT' ? '#fee2e2' : '#dbeafe', padding: '10px 6px', borderRadius: 10, minWidth: 0 }}>
                <div style={{ fontSize: 12, color: '#334155' }}>{tipo}</div>
                <strong style={{ display: 'block', fontSize: 13, overflowWrap: 'anywhere' }}>{moneda(numeroSeguro(tipo === 'IN' ? actual.in_amount : tipo === 'OUT' ? actual.out_amount : actual.cash))}</strong>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 13, marginTop: 12, color: '#475569' }}>
            Variación CASH respecto al mes anterior: <strong style={{ color: variacion === null ? '#475569' : variacion < 0 ? '#b91c1c' : '#15803d' }}>
              {variacion === null ? 'Sin dato del mes anterior' : `${variacion > 0 ? '+' : ''}${moneda(variacion)}`}
            </strong>
          </div>

          {/* ====================================================
              SECCIÓN 12. GRÁFICA DE LOS ÚLTIMOS 12 MESES
              Los botones muestran u ocultan cada serie.
              ==================================================== */}
          <h4 style={{ fontSize: 16, margin: '20px 0 8px' }}>Evolución de los últimos 12 meses</h4>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, marginBottom: 10 }}>
            {(['IN', 'OUT', 'CASH'] as Metrica[]).map(tipo => (
              <button key={tipo} type="button" aria-pressed={visibles[tipo]}
                onClick={() => setVisibles(prev => ({ ...prev, [tipo]: !prev[tipo] }))}
                style={{ border: `1px solid ${COLORES[tipo]}`, borderRadius: 9, padding: '7px 12px', fontWeight: 700, cursor: 'pointer',
                  background: visibles[tipo] ? COLORES[tipo] : '#fff', color: visibles[tipo] ? '#fff' : COLORES[tipo] }}>{tipo}</button>
            ))}
          </div>
          <div style={{ width: '100%', height: 300, minWidth: 0 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={evolucion} margin={{ top: 8, right: 10, bottom: 0, left: -18 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="mes" tick={{ fontSize: 10 }} interval={1} />
                <YAxis tick={{ fontSize: 10 }} tickFormatter={valor => `${valor}€`} />
                <Tooltip formatter={valor => valor == null ? 'Sin datos' : moneda(Number(valor))} />
                <ReferenceLine y={0} stroke="#64748b" />
                {(['IN', 'OUT', 'CASH'] as Metrica[]).filter(tipo => visibles[tipo]).map(tipo => (
                  <Line key={tipo} type="monotone" dataKey={tipo} name={tipo}
                    stroke={COLORES[tipo]} strokeWidth={tipo === 'CASH' ? 3.5 : 2.5}
                    dot={{ r: 3 }} activeDot={{ r: 5 }} connectNulls={false} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p style={{ color: '#64748b', fontSize: 12, margin: '6px 0 0' }}>Los meses sin registro no se consideran saldo cero.</p>
        </section>}
      </>}
    </main>
  );
}

// ============================================================
// SECCIÓN 13. ESTILOS REUTILIZABLES
// ============================================================
const panel = { background: '#fff', borderRadius: 16, padding: 13, marginBottom: 13, boxShadow: '0 2px 8px rgba(0,0,0,.05)' } as const;
const selector = { width: '100%', minWidth: 0, minHeight: 44, padding: 9, border: '1px solid #cbd5e1', borderRadius: 10, background: '#f8fafc', color: '#0f172a', fontSize: 15 } as const;
const tarjeta = { width: '100%', boxSizing: 'border-box', padding: '11px 12px', borderRadius: 13, textAlign: 'left', cursor: 'pointer', color: '#0f172a' } as const;
