'use client';

// ============================================================
// SECCIÃ“N 1. IMPORTACIONES Y TIPOS
// ============================================================
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';

type Gasto = {
  id: number;
  Fecha: string | null;
  Importe: number | null;
  Categoria: string | null;
  Subcategoria: string | null;
  Descripcion: string | null;
  Usuario: string | null;
};
type Oficial = {
  id: number;
  gasto_manual_id: number | null;
  fecha_valor: string | null;
  importe: number | null;
  categoria: string | null;
  subcategoria: string | null;
  descripcion: string | null;
};
type Movimiento = Gasto & { oficiales: Oficial[]; fechaVisible: string; origen: 'oficial' | 'manual'; oficialId: number | null; manualId: number | null; clave: string };
type Edicion = {
  id: number;
  fecha: string;
  importe: string;
  categoria: string;
  subcategoria: string;
  descripcion: string;
  vinculado: boolean;
};
type Categoria = { categoria: string; orden: number | null };
type Subcategoria = { categoria: string; subcategoria: string; orden: number | null };

const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO',
  'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
const COLORES: Record<string, string> = {
  INGRESO: '#16a34a', FIJOS: '#4ea5ec', COMIDA: '#eab308',
  LARA_LUCA: '#9333ea', 'VEHÍCULOS': '#1b52e9', OCIO: '#eb68a9',
  UNSELECTED: '#ff1100',
};

// ============================================================
// SECCIÃ“N 2. FUNCIONES AUXILIARES Y VALIDACIÃ“N
// ============================================================
function fechaValida(fecha: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false;
  const [y, m, d] = fecha.split('-').map(Number);
  const valor = new Date(y, m - 1, d);
  return valor.getFullYear() === y && valor.getMonth() === m - 1 && valor.getDate() === d;
}
function euros(valor: number | null): string {
  return Number(valor ?? 0).toLocaleString('es-ES', {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  }) + ' â‚¬';
}
function fechaES(fecha: string): string {
  if (!fechaValida(fecha)) return fecha || 'Sin fecha';
  const [y, m, d] = fecha.split('-');
  return `${d}/${m}/${y}`;
}
function importeValido(texto: string): number | null {
  const normalizado = texto.trim().replace(',', '.');
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(normalizado)) return null;
  const n = Number(normalizado);
  return Number.isFinite(n) ? n : null;
}

export default function DashboardMovimientos() {
  // ============================================================
  // SECCIÃ“N 3. ESTADOS DE FILTROS, DATOS Y EDICIÃ“N
  // ============================================================
  const [mes, setMes] = useState(() => new Date().getMonth() + 1);
  const [anio, setAnio] = useState(() => new Date().getFullYear());
  const [categoria, setCategoria] = useState('TODAS');
  const [subcategoria, setSubcategoria] = useState('TODAS');
  const [orden, setOrden] = useState<'fecha' | 'importe'>('fecha');
  const [movimientos, setMovimientos] = useState<Movimiento[]>([]);
  const [categoriasBD, setCategoriasBD] = useState<Categoria[]>([]);
  const [subcategoriasBD, setSubcategoriasBD] = useState<Subcategoria[]>([]);
  const [editando, setEditando] = useState<Edicion | null>(null);
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const bloqueo = useRef(false);

  // ============================================================
  // SECCIÃ“N 4. CARGA DE CATÃLOGOS DESDE SUPABASE
  // ============================================================
  useEffect(() => {
    let activo = true;
    async function cargarCatalogos() {
      const [cats, subs] = await Promise.all([
        supabase.from('categorias_carpetas').select('categoria,orden').eq('activa', true).order('orden'),
        supabase.from('subcategorias_carpetas').select('categoria,subcategoria,orden').eq('activa', true).order('orden'),
      ]);
      if (!activo) return;
      if (cats.error || subs.error) {
        setError('No se ha podido cargar el catÃ¡logo de categorÃ­as.');
        return;
      }
      setCategoriasBD(cats.data ?? []);
      setSubcategoriasBD(subs.data ?? []);
    }
    void cargarCatalogos();
    return () => { activo = false; };
  }, []);

  // ============================================================
  // SECCIÃ“N 5. CARGA DE MOVIMIENTOS Y SUS VINCULACIONES
  // Se consultan los gastos manuales y las referencias oficiales.
  // Si falla una consulta NO se muestran estados de vÃ­nculo falsos.
  // ============================================================
  const cargarMovimientos = useCallback(async () => {
    setCargando(true);
    setError('');
    // Se cargan todas las filas por pÃ¡ginas para evitar el lÃ­mite de 1000.
    async function todasLasFilas<T>(tabla: 'gastos' | 'gastos_oficiales', columnas: string): Promise<T[]> {
      const resultado: T[] = [];
      for (let inicio = 0; ; inicio += 500) {
        const { data, error: fallo } = await supabase.from(tabla)
          .select(columnas).order('id', { ascending: true }).range(inicio, inicio + 499);
        if (fallo) throw fallo;
        const lote = (data ?? []) as unknown as T[];
        resultado.push(...lote);
        if (lote.length < 500) break;
      }
      return resultado;
    }
    try {
      const [gastos, oficiales] = await Promise.all([
        todasLasFilas<Gasto>('gastos', 'id,Fecha,Importe,Categoria,Subcategoria,Descripcion,Usuario'),
        todasLasFilas<Oficial>('gastos_oficiales', 'id,gasto_manual_id,fecha_valor,importe,categoria,subcategoria,descripcion'),
      ]);
      // Una fila por oficial y solo los manuales pendientes.
      // La clave incluye el origen para evitar colisiones de IDs.
      const manualPorId = new Map(gastos.map(g => [g.id, g]));
      const vinculados = new Set(oficiales.filter(o => o.gasto_manual_id != null)
        .map(o => Number(o.gasto_manual_id)));
      const filasOficiales: Movimiento[] = oficiales.map(o => {
        const manual = o.gasto_manual_id == null ? null : manualPorId.get(o.gasto_manual_id) ?? null;
        return {
          id: o.id, Fecha: o.fecha_valor, Importe: o.importe,
          Categoria: o.categoria, Subcategoria: o.subcategoria,
          Descripcion: o.descripcion, Usuario: manual?.Usuario ?? 'Auto',
          oficiales: [o], fechaVisible: o.fecha_valor ?? '', origen: 'oficial',
          oficialId: o.id, manualId: o.gasto_manual_id, clave: `oficial-${o.id}`,
        };
      });
      const filasManuales: Movimiento[] = gastos.filter(g => !vinculados.has(g.id)).map(g => ({
        ...g, oficiales: [], fechaVisible: g.Fecha ?? '', origen: 'manual',
        oficialId: null, manualId: g.id, clave: `manual-${g.id}`,
      }));
      setMovimientos([...filasOficiales, ...filasManuales]);
    } catch (fallo) {
      console.error('Error cargando movimientos', fallo);
      setMovimientos([]);
      setError('No se han podido cargar los movimientos y sus vÃ­nculos.');
    } finally {
      setCargando(false);
    }
  }, []);
  useEffect(() => { void cargarMovimientos(); }, [cargarMovimientos]);

  // ============================================================
  // SECCIÃ“N 6. FILTROS Y ORDENACIÃ“N
  // ============================================================
  const opcionesCategorias = Array.from(new Set([
    ...categoriasBD.map(c => c.categoria),
    ...movimientos.map(m => m.Categoria).filter((c): c is string => !!c),
  ])).sort((a, b) => a.localeCompare(b, 'es'));
  const opcionesSubcategorias = Array.from(new Set([
    ...subcategoriasBD.filter(s => categoria === 'TODAS' || s.categoria === categoria).map(s => s.subcategoria),
    ...movimientos.filter(m => categoria === 'TODAS' || m.Categoria === categoria)
      .map(m => m.Subcategoria).filter((s): s is string => !!s),
  ])).sort((a, b) => a.localeCompare(b, 'es'));
  const anios = Array.from(new Set([
    anio, new Date().getFullYear(), ...movimientos.map(m => Number(m.fechaVisible.slice(0, 4)))
      .filter(n => Number.isInteger(n) && n > 1900),
  ])).sort((a, b) => b - a);
  const visibles = movimientos.filter(m => {
    if (!fechaValida(m.fechaVisible)) return false;
    const [y, mm] = m.fechaVisible.split('-').map(Number);
    return y === anio && mm === mes &&
      (categoria === 'TODAS' || m.Categoria === categoria) &&
      (subcategoria === 'TODAS' || m.Subcategoria === subcategoria);
  }).sort((a, b) => {
    if (orden === 'importe') {
      const diferencia = Math.abs(Number(b.Importe ?? 0)) - Math.abs(Number(a.Importe ?? 0));
      if (diferencia !== 0) return diferencia;
    }
    return b.fechaVisible.localeCompare(a.fechaVisible) || b.id - a.id;
  });

  // ============================================================
  // SECCIÃ“N 7. APERTURA Y VALIDACIÃ“N DE LA EDICIÃ“N
  // ============================================================
  function abrirEdicion(m: Movimiento) {
    setError(''); setMensaje('');
    if (m.origen === 'oficial') {
      setError('Los movimientos bancarios se editan desde Gastos de administraciÃ³n para proteger la conciliaciÃ³n.');
      return;
    }
    if (m.oficiales.length > 1) {
      setError('Este gasto tiene varios movimientos oficiales vinculados. Revisa la relaciÃ³n antes de editarlo.');
      return;
    }
    setEditando({
      id: m.id, fecha: m.fechaVisible, importe: String(m.Importe ?? ''),
      categoria: m.Categoria ?? '', subcategoria: m.Subcategoria ?? '',
      descripcion: m.Descripcion ?? '', vinculado: m.oficiales.length > 0,
    });
  }
  function validarEdicion(e: Edicion) {
    if (!fechaValida(e.fecha)) throw new Error('Selecciona una fecha vÃ¡lida.');
    if (!categoriasBD.some(c => c.categoria === e.categoria)) throw new Error('Selecciona una categorÃ­a activa.');
    if (!subcategoriasBD.some(s => s.categoria === e.categoria && s.subcategoria === e.subcategoria)) {
      throw new Error('Selecciona una subcategorÃ­a activa de esa categorÃ­a.');
    }
    if (!e.vinculado && importeValido(e.importe) === null) throw new Error('Introduce un importe vÃ¡lido (mÃ¡ximo dos decimales).');
  }

  // ============================================================
  // SECCIÃ“N 8. GUARDADO CON REVISIÃ“N DE VÃNCULOS
  // IMPORTANTE: Supabase JS no proporciona transacciones multi-tabla.
  // Se guarda primero el oficial y despuÃ©s el manual. Si falla el
  // segundo se intenta revertir el primero y se informa del riesgo.
  // Para atomicidad garantizada harÃ¡ falta una funciÃ³n SQL RPC.
  // ============================================================
  async function guardarEdicion() {
    if (!editando || bloqueo.current) return;
    bloqueo.current = true; setOcupado(true); setError(''); setMensaje('');
    try {
      validarEdicion(editando);
      const { data: manual, error: errorManual } = await supabase.from('gastos')
        .select('id,Fecha,Importe,Categoria,Subcategoria,Descripcion,Usuario')
        .eq('id', editando.id).single();
      if (errorManual || !manual) throw new Error('No se ha podido verificar el gasto.');
      const { data: relacionados, error: errorRelacion } = await supabase.from('gastos_oficiales')
        .select('id,gasto_manual_id,fecha_valor,categoria,subcategoria,descripcion')
        .eq('gasto_manual_id', editando.id);
      if (errorRelacion || !relacionados) throw new Error('No se ha podido verificar la vinculaciÃ³n.');
      if (relacionados.length > 1) throw new Error('Hay varios oficiales vinculados. EdiciÃ³n bloqueada por seguridad.');
      const vinculado = relacionados.length === 1;
      if (vinculado !== editando.vinculado) throw new Error('La vinculaciÃ³n ha cambiado. Recarga la pantalla.');
      if (vinculado && Number(manual.Importe) !== Number(editando.importe)) {
        throw new Error('El importe de un gasto vinculado no puede modificarse.');
      }
      const datosManual: Record<string, string | number> = {
        Fecha: editando.fecha, Categoria: editando.categoria,
        Subcategoria: editando.subcategoria, Descripcion: editando.descripcion.trim(),
      };
      if (!vinculado) datosManual.Importe = importeValido(editando.importe)!;
      if (vinculado) {
        const original = relacionados[0] as Oficial;
        const { data: actualizado, error: errorOficial } = await supabase.from('gastos_oficiales')
          .update({ fecha_valor: editando.fecha, categoria: editando.categoria,
            subcategoria: editando.subcategoria, descripcion: editando.descripcion.trim() })
          .eq('id', original.id).eq('gasto_manual_id', editando.id).select('id');
        if (errorOficial || actualizado?.length !== 1) throw new Error('No se ha podido actualizar el movimiento oficial.');
        const { data: manualActualizado, error: errorGuardado } = await supabase.from('gastos')
          .update(datosManual).eq('id', editando.id).select('id');
        if (errorGuardado || manualActualizado?.length !== 1) {
          const { data: revertido, error: errorReversion } = await supabase.from('gastos_oficiales')
            .update({ fecha_valor: original.fecha_valor, categoria: original.categoria,
              subcategoria: original.subcategoria, descripcion: original.descripcion })
            .eq('id', original.id).select('id');
          if (errorReversion || revertido?.length !== 1) {
            throw new Error('Error grave: no se pudo completar ni revertir la actualizaciÃ³n. Revisa ambas tablas en Supabase.');
          }
          throw new Error('No se guardÃ³ el gasto manual. Se ha revertido el cambio oficial.');
        }
      } else {
        const { data: actualizado, error: errorGuardado } = await supabase.from('gastos')
          .update(datosManual).eq('id', editando.id).select('id');
        if (errorGuardado || actualizado?.length !== 1) throw new Error('No se ha podido guardar el gasto manual.');
      }
      setEditando(null);
      setMensaje('Movimiento actualizado.');
      await cargarMovimientos();
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : 'Error al guardar.');
    } finally {
      bloqueo.current = false; setOcupado(false);
    }
  }

  // ============================================================
  // SECCIÃ“N 9. ELIMINACIÃ“N SOLO DE GASTOS NO VINCULADOS
  // Se vuelve a consultar la relaciÃ³n justo antes del borrado.
  // La clave forÃ¡nea de Supabase aÃ±ade una protecciÃ³n adicional.
  // ============================================================
  async function borrarMovimiento(m: Movimiento) {
    if (bloqueo.current) return;
    if (m.oficiales.length) { setError('No se puede eliminar un gasto vinculado al banco.'); return; }
    if (!window.confirm('Â¿Seguro que quieres eliminar este movimiento?')) return;
    bloqueo.current = true; setOcupado(true); setError(''); setMensaje('');
    try {
      const { data: relacionados, error: fallo } = await supabase.from('gastos_oficiales')
        .select('id').eq('gasto_manual_id', m.id).limit(1);
      if (fallo || !relacionados) throw new Error('No se ha podido comprobar la vinculaciÃ³n. No se elimina.');
      if (relacionados.length) throw new Error('Este gasto ya estÃ¡ vinculado a un oficial y no puede eliminarse.');
      const { data: borrado, error: falloBorrado } = await supabase.from('gastos')
        .delete().eq('id', m.id).select('id');
      if (falloBorrado || borrado?.length !== 1) throw new Error('No se ha podido eliminar el gasto.');
      setMensaje('Movimiento eliminado.');
      await cargarMovimientos();
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : 'Error al eliminar.');
    } finally { bloqueo.current = false; setOcupado(false); }
  }

  // ============================================================
  // SECCIÃ“N 10. INTERFAZ DE FILTROS Y LEYENDA
  // ============================================================
  return (
    <div style={{ maxWidth: 680, margin: '0 auto', width: '100%' }}>
      <section style={{ background: 'white', borderRadius: 16, padding: 12, marginBottom: 12 }}>
        <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 10px' }}>Movimientos</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 8 }}>
          <select aria-label="Mes" value={mes} onChange={e => setMes(Number(e.target.value))} style={selectorStyle}>
            {MESES.map((nombre, i) => <option key={nombre} value={i + 1}>{nombre}</option>)}
          </select>
          <select aria-label="AÃ±o" value={anio} onChange={e => setAnio(Number(e.target.value))} style={selectorStyle}>
            {anios.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
          <select aria-label="CategorÃ­a" value={categoria} onChange={e => { setCategoria(e.target.value); setSubcategoria('TODAS'); }} style={selectorStyle}>
            <option value="TODAS">TODAS las categorÃ­as</option>
            {opcionesCategorias.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <select aria-label="SubcategorÃ­a" value={subcategoria} onChange={e => setSubcategoria(e.target.value)} style={selectorStyle}>
            <option value="TODAS">TODAS las subcategorÃ­as</option>
            {opcionesSubcategorias.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <select aria-label="Orden" value={orden} onChange={e => setOrden(e.target.value as 'fecha' | 'importe')}
          style={{ ...selectorStyle, width: '100%', marginTop: 8 }}>
          <option value="fecha">Fecha: mÃ¡s recientes primero</option>
          <option value="importe">Importe: mayor valor absoluto primero</option>
        </select>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12, marginTop: 10, color: '#475569' }}>
          <span><span style={{ color: '#16a34a' }}>{'\u25CF'}</span> Oficial vinculado</span><span><span style={{ color: '#2563eb' }}>{'\u25CF'}</span> Oficial sin manual</span>
          <span><span style={{ color: '#f59e0b' }}>{'\u25CF'}</span> Sin vincular</span>
        </div>
        <div style={{ fontSize: 12, marginTop: 5, color: '#64748b' }}>Movimientos: {visibles.length} Â· Oficiales y manuales pendientes</div>
      </section>
      {error && <div role="alert" style={{ color: '#991b1b', background: '#fee2e2', padding: 10, borderRadius: 8, marginBottom: 10 }}>{error}</div>}
      {mensaje && <div role="status" style={{ color: '#166534', background: '#dcfce7', padding: 10, borderRadius: 8, marginBottom: 10 }}>{mensaje}</div>}
      {cargando ? <p>Cargando movimientos...</p> : visibles.length === 0 ? <p>No hay movimientos para estos filtros.</p> : null}

      {/* ========================================================
          SECCIÃ“N 11. TARJETAS DE MOVIMIENTOS COMPACTAS
          ======================================================== */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
        {visibles.map(m => (
          <article key={m.clave} style={{ background: 'white', borderLeft: `5px solid ${COLORES[m.Categoria ?? ''] ?? '#64748b'}`,
            borderRadius: 12, padding: '9px 10px', boxShadow: '0 2px 6px rgba(0,0,0,.06)' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 7 }}>
              <span title={m.origen === 'manual' ? 'Manual pendiente' : m.manualId != null ? 'Oficial vinculado' : 'Oficial sin manual'}
                aria-label={m.origen === 'manual' ? 'Manual pendiente' : m.manualId != null ? 'Oficial vinculado' : 'Oficial sin manual'}
                style={{ display: 'inline-block', width: 12, height: 12, minWidth: 12, marginTop: 5, borderRadius: '50%', backgroundColor: m.origen === 'manual' ? '#f59e0b' : m.manualId != null ? '#16a34a' : '#2563eb' }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700, overflowWrap: 'anywhere' }}>{m.Categoria || 'Sin categorÃ­a'}</div>
                <div style={{ fontSize: 14, color: '#475569', overflowWrap: 'anywhere' }}>{m.Subcategoria || 'Sin subcategorÃ­a'}</div>
              </div>
              <strong style={{ fontSize: 17, whiteSpace: 'nowrap', color: Number(m.Importe ?? 0) >= 0 ? '#15803d' : '#b91c1c' }}>
                {euros(m.Importe)}
              </strong>
              <button type="button" aria-label="Editar movimiento" onClick={() => abrirEdicion(m)} disabled={ocupado || m.origen === 'oficial'} style={iconoStyle}>{'\u270F\uFE0F'}</button>
              <button type="button" aria-label={m.origen === 'oficial' ? 'No se puede eliminar un movimiento oficial' : 'Eliminar movimiento'}
                title={m.origen === 'oficial' ? 'Oficial: no se puede eliminar' : 'Eliminar'}
                onClick={() => void borrarMovimiento(m)} disabled={ocupado || m.origen === 'oficial'}
                style={{ ...iconoStyle, opacity: m.origen === 'oficial' ? .3 : 1 }}>{'\uD83D\uDDD1\uFE0F'}</button>
            </div>
            {m.Descripcion && <div style={{ fontSize: 13, color: '#334155', marginTop: 4, overflowWrap: 'anywhere' }}>{m.Descripcion}</div>}
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 3 }}>{'\uD83D\uDCC5'} {fechaES(m.fechaVisible)}</div>
          </article>
        ))}
      </div>

      {/* ========================================================
          SECCIÃ“N 12. VENTANA MODAL DE EDICIÃ“N
          ======================================================== */}
      {editando && <div role="presentation" style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,.55)',
        display: 'flex', justifyContent: 'center', alignItems: 'center', padding: 12 }}>
        <div role="dialog" aria-modal="true" aria-label="Editar movimiento" style={{ width: '100%', maxWidth: 440,
          maxHeight: '90vh', overflowY: 'auto', borderRadius: 16, padding: 16, background: 'white' }}>
          <h3 style={{ margin: '0 0 12px', fontSize: 20, fontWeight: 700 }}>Editar movimiento</h3>
          <p style={{ fontSize: 13, color: '#475569', marginBottom: 10 }}>
            {'Manual pendiente: se actualiza en gastos.'}
          </p>
          <label style={etiquetaStyle}>Fecha {editando.vinculado ? 'de valor' : 'del gasto'}
            <input type="date" value={editando.fecha} onChange={e => setEditando({ ...editando, fecha: e.target.value })}
              disabled={ocupado} style={selectorStyle} />
          </label>
          <label style={etiquetaStyle}>Importe
            <input type="text" inputMode="decimal" value={editando.importe}
              onChange={e => setEditando({ ...editando, importe: e.target.value })}
              disabled={ocupado || editando.vinculado} style={{ ...selectorStyle, background: editando.vinculado ? '#e2e8f0' : '#f8fafc' }} />
          </label>
          <label style={etiquetaStyle}>CategorÃ­a
            <select value={editando.categoria} onChange={e => setEditando({ ...editando, categoria: e.target.value, subcategoria: '' })}
              disabled={ocupado} style={selectorStyle}>
              <option value="">Seleccionar categorÃ­a</option>
              {categoriasBD.map(c => <option key={c.categoria} value={c.categoria}>{c.categoria}</option>)}
            </select>
          </label>
          <label style={etiquetaStyle}>SubcategorÃ­a
            <select value={editando.subcategoria} onChange={e => setEditando({ ...editando, subcategoria: e.target.value })}
              disabled={ocupado} style={selectorStyle}>
              <option value="">Seleccionar subcategorÃ­a</option>
              {subcategoriasBD.filter(s => s.categoria === editando.categoria).map(s =>
                <option key={`${s.categoria}-${s.subcategoria}`} value={s.subcategoria}>{s.subcategoria}</option>)}
            </select>
          </label>
          <label style={etiquetaStyle}>DescripciÃ³n
            <textarea rows={3} value={editando.descripcion} onChange={e => setEditando({ ...editando, descripcion: e.target.value })}
              disabled={ocupado} style={{ ...selectorStyle, resize: 'vertical' }} />
          </label>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button type="button" onClick={() => void guardarEdicion()} disabled={ocupado} style={{ ...accionStyle, background: '#2563eb' }}>
              {ocupado ? 'Guardando...' : 'Guardar'}</button>
            <button type="button" onClick={() => setEditando(null)} disabled={ocupado} style={{ ...accionStyle, background: '#64748b' }}>Cancelar</button>
          </div>
        </div>
      </div>}
    </div>
  );
}

// ============================================================
// SECCIÃ“N 13. ESTILOS REUTILIZABLES
// ============================================================
const selectorStyle = {
  display: 'block', width: '100%', boxSizing: 'border-box', minWidth: 0,
  minHeight: 42, padding: '8px', borderRadius: 9, border: '1px solid #cbd5e1',
  background: '#f8fafc', color: '#111827', fontSize: 15,
} as const;
const etiquetaStyle = { display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 9 } as const;
const iconoStyle = { border: 'none', background: 'transparent', cursor: 'pointer', padding: '2px', fontSize: 17, minWidth: 27 } as const;
const accionStyle = { flex: 1, border: 'none', borderRadius: 9, padding: 12, color: 'white', fontWeight: 700, cursor: 'pointer' } as const;
