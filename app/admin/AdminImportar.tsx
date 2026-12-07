'use client';

// ============================================================
// SECCION 1. IMPORTACIONES, TIPOS Y CONFIGURACION
// Sustituye por completo el importador anterior.
// Solo escribe movimientos bancarios en gastos_oficiales.
// ============================================================
import { useMemo, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabase';

type Banco = {
  fecha_operacion: string; fecha_valor: string; concepto: string;
  descripcion_banco: string; referencia: string; importe: number; saldo_banco: number;
};
type Manual = { id: number; Fecha: string | null; Importe: number | null; Categoria: string | null; Subcategoria: string | null; Descripcion: string | null };
type Oficial = Banco & { id: number; gasto_manual_id: number | null; identificador_bancario: string | null };
type Regla = { id: number; patron: string; categoria: string; subcategoria: string; descripcion: string | null; prioridad: number | null; activa: boolean | null };
type Categoria = { categoria: string; activa: boolean | null };
type Subcategoria = { categoria: string; subcategoria: string; activa: boolean | null };
type Estado = 'verde' | 'amarillo' | 'rojo' | 'gris' | 'naranja';
type Fila = Banco & {
  filaExcel: number; clave: string; categoria: string; subcategoria: string; descripcion: string;
  metodo: string; manualId: number | null; candidatos: Manual[]; reglas: Regla[];
  duplicadoId: number | null; conflicto: boolean; excluida: boolean; guardada: boolean;
  decision: boolean; aviso: string;
};
const LOTE = 500;

// ============================================================
// SECCION 2. NORMALIZACION Y VALIDACION DE DATOS BANCARIOS
// IMPORTANTE: fecha_valor NO participa en el identificador.
// El saldo y el importe se convierten a centimos exactos.
// ============================================================
function texto(v: unknown): string { return v == null ? '' : String(v).trim(); }
function normalizar(v: unknown): string { return texto(v).normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleUpperCase('es'); }
function centimos(n: number): number { return Math.round(n * 100); }
function dinero(n: number): string { return n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'; }
function fechaValida(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1, d));
  return x.getUTCFullYear() === y && x.getUTCMonth() + 1 === m && x.getUTCDate() === d;
}
function fechaSQL(v: unknown): string {
  if (v instanceof Date) return `${v.getUTCFullYear()}-${String(v.getUTCMonth()+1).padStart(2,'0')}-${String(v.getUTCDate()).padStart(2,'0')}`;
  if (typeof v === 'number' && Number.isFinite(v)) {
    const p = XLSX.SSF.parse_date_code(v);
    if (p) return `${p.y}-${String(p.m).padStart(2,'0')}-${String(p.d).padStart(2,'0')}`;
  }
  const s = texto(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}` : '';
}
function numero(v: unknown): number {
  if (typeof v === 'number') return v;
  const s = texto(v).replace(/\s/g, '');
  if (!s) return NaN;
  const normal = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  return Number(normal);
}
function claveBanco(b: Banco): string {
  // JSON conserva los limites de cada campo y evita concatenaciones ambiguas.
  return JSON.stringify([b.fecha_operacion, centimos(b.importe), normalizar(b.concepto),
    normalizar(b.descripcion_banco), normalizar(b.referencia), centimos(b.saldo_banco)]);
}
function dias(a: string, b: string): number {
  const da = Date.parse(`${a}T00:00:00Z`), db = Date.parse(`${b}T00:00:00Z`);
  return Math.abs(da - db) / 86400000;
}
function mensajeError(e: unknown): string { return e instanceof Error ? e.message : 'Error desconocido.'; }

// ============================================================
// SECCION 3. LECTURA COMPLETA DE LAS TABLAS DE SUPABASE
// Si una consulta falla, NO se habilita la importacion parcial.
// ============================================================
async function leerTodo<T>(tabla: 'gastos' | 'gastos_oficiales' | 'conceptos_recurrentes' | 'categorias_carpetas' | 'subcategorias_carpetas'): Promise<T[]> {
  const acumulado: T[] = [];
  for (let desde = 0; ; desde += LOTE) {
    const { data, error } = await supabase.from(tabla).select('*').order(tabla === 'categorias_carpetas' ? 'categoria' : 'id', { ascending: true }).range(desde, desde + LOTE - 1);
    if (error) throw new Error(`No se pudo leer ${tabla}: ${error.message}`);
    const bloque = (data ?? []) as T[];
    acumulado.push(...bloque);
    if (bloque.length < LOTE) break;
  }
  return acumulado;
}

// ============================================================
// SECCION 4. ANALISIS DE COINCIDENCIAS Y DUPLICADOS
// Una misma referencia NO implica que dos operaciones sean iguales.
// Dos filas con la misma clave completa requieren revision si
// no hay evidencia suficiente para distinguirlas.
// ============================================================
function analizar(bancos: (Banco & { filaExcel: number })[], manuales: Manual[], oficiales: Oficial[], reglas: Regla[]): Fila[] {
  const existentes = new Map<string, Oficial[]>();
  const vinculados = new Set(oficiales.filter(o => o.gasto_manual_id != null).map(o => Number(o.gasto_manual_id)));
  for (const o of oficiales) {
    if (!fechaValida(o.fecha_operacion) || !Number.isFinite(Number(o.importe)) || !Number.isFinite(Number(o.saldo_banco))) continue;
    const k = claveBanco({ ...o, importe: Number(o.importe), saldo_banco: Number(o.saldo_banco) });
    existentes.set(k, [...(existentes.get(k) ?? []), o]);
  }
  const grupos = new Map<string, number>();
  for (const b of bancos) grupos.set(claveBanco(b), (grupos.get(claveBanco(b)) ?? 0) + 1);
  const propuestas = bancos.map(b => {
    const clave = claveBanco(b);
    const duplicados = existentes.get(clave) ?? [];
    const candidatos = manuales.filter(m => !vinculados.has(m.id) && fechaValida(m.Fecha ?? '') &&
      Number.isFinite(Number(m.Importe)) && centimos(Number(m.Importe)) === centimos(b.importe) &&
      dias(m.Fecha!, b.fecha_operacion) <= 7).sort((a, c) => dias(a.Fecha!, b.fecha_operacion) - dias(c.Fecha!, b.fecha_operacion));
    const coincidencias = reglas.filter(r => r.activa !== false && normalizar(r.patron) &&
      `${normalizar(b.concepto)} ${normalizar(b.descripcion_banco)}`.includes(normalizar(r.patron)))
      .sort((a, c) => Number(a.prioridad ?? 100) - Number(c.prioridad ?? 100));
    const ambigua = candidatos.length > 1 || (candidatos.length === 0 && coincidencias.length > 1);
    const regla = coincidencias.length === 1 && candidatos.length === 0 ? coincidencias[0] : null;
    // Prioridad: un unico gasto manual libre, aunque tambien exista una regla recurrente.
    const manual = candidatos.length === 1 ? candidatos[0] : null;
    const conflicto = (grupos.get(clave) ?? 0) > 1;
    return {
      ...b, clave, categoria: manual?.Categoria ?? regla?.categoria ?? '',
      subcategoria: manual?.Subcategoria ?? regla?.subcategoria ?? '',
      descripcion: manual?.Descripcion ?? regla?.descripcion ?? '',
      metodo: manual ? `Manual #${manual.id}` : regla ? `Recurrente #${regla.id}` : 'Sin clasificar',
      manualId: manual?.id ?? null, candidatos, reglas: coincidencias,
      duplicadoId: duplicados.length ? duplicados[0].id : null, conflicto,
      excluida: false, guardada: false, decision: !ambigua,
      aviso: conflicto ? 'Varias filas del Excel tienen la misma identidad bancaria. Revisar.' :
        duplicados.length ? `Ya existe el oficial #${duplicados[0].id}` : ambigua ? 'Selecciona la propuesta adecuada.' : '',
    };
  });
  // Si dos movimientos distintos pretenden usar el mismo gasto manual,
  // ninguno queda elegido automaticamente: el usuario decide.
  const uso = new Map<number, number>();
  for (const f of propuestas) if (f.manualId != null) uso.set(f.manualId, (uso.get(f.manualId) ?? 0) + 1);
  return propuestas.map(f => f.manualId != null && (uso.get(f.manualId) ?? 0) > 1
    ? { ...f, manualId: null, metodo: 'Sin clasificar', categoria: '', subcategoria: '', descripcion: '', decision: false, aviso: 'El mismo gasto manual coincide con varios movimientos bancarios. Selecciona uno.' }
    : f);
}

// ============================================================
// SECCION 5. COMPONENTE, ESTADO Y REGLAS DE COLOR
// ============================================================
export default function AdminImportar() {
  const [filas, setFilas] = useState<Fila[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [subcategorias, setSubcategorias] = useState<Subcategoria[]>([]);
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const bloqueo = useRef(false);
  const [filtro, setFiltro] = useState<'todos' | Estado>('todos');
  function clasificacionValida(f: Fila): boolean {
    return categorias.some(c => c.categoria === f.categoria && c.activa !== false) &&
      subcategorias.some(s => s.categoria === f.categoria && s.subcategoria === f.subcategoria && s.activa !== false);
  }
  function estado(f: Fila): Estado {
    if (f.duplicadoId != null || f.guardada || f.excluida) return 'gris';
    if (f.conflicto || !f.decision) return 'amarillo';
    if (!clasificacionValida(f)) return 'rojo';
    if (f.metodo === 'Sin clasificar') return 'naranja';
    return 'verde';
  }
  function validaParaGuardar(f: Fila): boolean {
    return !f.guardada && !f.excluida && f.duplicadoId == null && !f.conflicto && f.decision && clasificacionValida(f);
  }
  const resumen = useMemo(() => ({
    total: filas.length, validos: filas.filter(validaParaGuardar).length,
    pendientes: filas.filter(f => !f.guardada && !f.excluida && f.duplicadoId == null && !validaParaGuardar(f)).length,
    duplicados: filas.filter(f => f.duplicadoId != null).length,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [filas, categorias, subcategorias]);
  const visibles = filas.filter(f => filtro === 'todos' || estado(f) === filtro);
  function actualizarFila(n: number, cambios: Partial<Fila>) {
    setFilas(prev => prev.map(f => f.filaExcel === n ? { ...f, ...cambios } : f));
  }

  // ============================================================
  // SECCION 6. CARGA DEL EXCEL Y COMPARACION CON SUPABASE
  // Se localizan encabezados por nombre, no por posicion fija.
  // ============================================================
  async function cargarExcel(e: ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0];
    e.target.value = '';
    if (!archivo || bloqueo.current) return;
    bloqueo.current = true; setCargando(true); setError(''); setMensaje(''); setFilas([]);
    try {
      const libro = XLSX.read(await archivo.arrayBuffer(), { type: 'array', cellDates: false });
      const hoja = libro.Sheets[libro.SheetNames[0]];
      if (!hoja) throw new Error('El Excel no tiene hojas.');
      const matriz = XLSX.utils.sheet_to_json<unknown[]>(hoja, { header: 1, defval: '', raw: true });
      const normalCabecera = (v: unknown) => normalizar(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z]/g, '');
      const nombres = ['FECHAOPER', 'FECHAVALOR', 'CONCEPTO', 'DESCRIPCION', 'REFERENCIA', 'IMPORTE', 'SALDO'];
      const cabecera = matriz.findIndex(f => nombres.every(n => f.some(c => normalCabecera(c) === n)));
      if (cabecera < 0) throw new Error('No se encontraron las columnas Fecha Oper, Fecha Valor, Concepto, Descripción, Referencia, Importe y Saldo.');
      const indices = nombres.map(n => matriz[cabecera].findIndex(c => normalCabecera(c) === n));
      const bancos: (Banco & { filaExcel: number })[] = [];
      for (let i = cabecera + 1; i < matriz.length; i++) {
        const row = matriz[i];
        if (!row || row.every(c => texto(c) === '')) continue;
        const [op, val, con, des, ref, imp, sal] = indices.map(j => row[j]);
        const b = { filaExcel: i + 1, fecha_operacion: fechaSQL(op), fecha_valor: fechaSQL(val),
          concepto: texto(con), descripcion_banco: texto(des), referencia: texto(ref),
          importe: numero(imp), saldo_banco: numero(sal) };
        if (!fechaValida(b.fecha_operacion) || (b.fecha_valor && !fechaValida(b.fecha_valor)) ||
          !Number.isFinite(b.importe) || !Number.isFinite(b.saldo_banco) ||
          Math.abs(b.importe * 100 - Math.round(b.importe * 100)) > 1e-6 ||
          !b.concepto) throw new Error(`Datos bancarios incompletos o inválidos en fila ${i + 1}. No se importa nada.`);
        bancos.push(b);
      }
      if (!bancos.length) throw new Error('No hay movimientos en el Excel.');
      const [manuales, oficiales, reglas, cats, subs] = await Promise.all([
        leerTodo<Manual>('gastos'), leerTodo<Oficial>('gastos_oficiales'),
        leerTodo<Regla>('conceptos_recurrentes'), leerTodo<Categoria>('categorias_carpetas'),
        leerTodo<Subcategoria>('subcategorias_carpetas'),
      ]);
      setCategorias(cats); setSubcategorias(subs);
      setFilas(analizar(bancos, manuales, oficiales, reglas));
      setMensaje('Análisis terminado. Revisa las filas antes de guardar.');
    } catch (err) { setError(mensajeError(err)); setFilas([]); }
    finally { bloqueo.current = false; setCargando(false); }
  }

  // ============================================================
  // SECCION 7. RESOLUCION MANUAL DE COINCIDENCIAS
  // Un gasto manual solo puede asignarse a una fila del lote.
  // ============================================================
  function usarManual(f: Fila, id: number) {
    if (filas.some(o => o.filaExcel !== f.filaExcel && !o.excluida && o.manualId === id)) {
      setError(`El gasto manual #${id} ya está seleccionado en otra fila.`); return;
    }
    const m = f.candidatos.find(c => c.id === id);
    if (!m) return;
    actualizarFila(f.filaExcel, { categoria: m.Categoria ?? '', subcategoria: m.Subcategoria ?? '',
      descripcion: m.Descripcion ?? '', manualId: id, metodo: `Manual #${id}`, decision: true, aviso: '' });
    setError('');
  }
  function usarRegla(f: Fila, id: number) {
    const r = f.reglas.find(c => c.id === id);
    if (!r) return;
    actualizarFila(f.filaExcel, { categoria: r.categoria, subcategoria: r.subcategoria,
      descripcion: r.descripcion ?? '', manualId: null, metodo: `Recurrente #${id}`, decision: true, aviso: '' });
  }
  function sinManual(f: Fila) {
    actualizarFila(f.filaExcel, { manualId: null, metodo: 'Manual (sin vínculo)', decision: true,
      aviso: 'Clasificación elegida manualmente. Comprueba categoría y subcategoría.' });
  }

  // ============================================================
  // SECCION 8. GUARDADO CONTROLADO DE MOVIMIENTOS VALIDOS
  // Recomprueba duplicados y vínculos inmediatamente antes de insertar.
  // ATENCION: para evitar carreras entre sesiones se necesita además
  // una restriccion UNIQUE sobre identificador_bancario en PostgreSQL.
  // Esta pantalla NO crea ni modifica restricciones de Supabase.
  // ============================================================
  async function guardarGastos() {
    if (bloqueo.current) return;
    const elegibles = filas.filter(validaParaGuardar);
    if (!elegibles.length) { setError('No hay movimientos válidos para guardar.'); return; }
    const pendientesPrevios = filas.filter(f => !f.guardada && f.duplicadoId == null && !validaParaGuardar(f));
    if (!window.confirm(`Se intentarán guardar ${elegibles.length} movimientos válidos. ${pendientesPrevios.length ? `⚠️ ATENCIÓN: ${pendientesPrevios.length} movimientos del extracto seguirán pendientes de importar. ` : ''}¿Continuar?`)) return;
    bloqueo.current = true; setGuardando(true); setError(''); setMensaje('');
    let guardados = 0, omitidos = 0;
    try {
      const oficiales = await leerTodo<Oficial>('gastos_oficiales');
      const claves = new Set(oficiales.filter(o => fechaValida(o.fecha_operacion) && Number.isFinite(Number(o.importe)) && Number.isFinite(Number(o.saldo_banco)))
        .map(o => claveBanco({ ...o, importe: Number(o.importe), saldo_banco: Number(o.saldo_banco) })));
      const manualesVinculados = new Set(oficiales.filter(o => o.gasto_manual_id != null).map(o => Number(o.gasto_manual_id)));
      const usados = new Set<number>();
      for (const f of elegibles) {
        if (claves.has(f.clave) || (f.manualId != null && (manualesVinculados.has(f.manualId) || usados.has(f.manualId)))) {
          omitidos++; actualizarFila(f.filaExcel, { conflicto: true, aviso: 'Conflicto detectado al guardar. Revisa este movimiento.' }); continue;
        }
        // Reconsulta individual para reducir el riesgo de cambios simultáneos.
        const { data: posible, error: fallo } = await supabase.from('gastos_oficiales')
          .select('id,fecha_operacion,concepto,descripcion_banco,referencia,importe,saldo_banco,gasto_manual_id')
          .eq('fecha_operacion', f.fecha_operacion).eq('importe', f.importe);
        if (fallo) throw new Error('No se pudo verificar duplicados. Guardado detenido.');
        const repetido = (posible ?? []).find(o => Number.isFinite(Number(o.saldo_banco)) &&
          claveBanco({ fecha_operacion: o.fecha_operacion, fecha_valor: '', concepto: o.concepto,
            descripcion_banco: o.descripcion_banco, referencia: o.referencia,
            importe: Number(o.importe), saldo_banco: Number(o.saldo_banco) }) === f.clave);
        if (repetido) {
          omitidos++; claves.add(f.clave); actualizarFila(f.filaExcel, { duplicadoId: repetido.id, aviso: `Duplicado oficial #${repetido.id}` }); continue;
        }
        if (f.manualId != null) {
          const { data: rel, error: er } = await supabase.from('gastos_oficiales').select('id').eq('gasto_manual_id', f.manualId).limit(1);
          if (er) throw new Error('No se pudo comprobar un vínculo manual. Guardado detenido.');
          if (rel?.length) { omitidos++; actualizarFila(f.filaExcel, { conflicto: true, aviso: 'El gasto manual ya está vinculado.' }); continue; }
        }
        const payload = {
          fecha_operacion: f.fecha_operacion, fecha_valor: f.fecha_valor || null, concepto: f.concepto,
          descripcion_banco: f.descripcion_banco, referencia: f.referencia || null,
          importe: f.importe, saldo_banco: f.saldo_banco, categoria: f.categoria,
          subcategoria: f.subcategoria, descripcion: f.descripcion.trim(), gasto_manual_id: f.manualId,
          identificador_bancario: f.clave, estado_revision: 'revisado',
        };
        const { data, error: insertError } = await supabase.from('gastos_oficiales').insert(payload).select('id');
        if (insertError || data?.length !== 1) throw new Error(`Guardado detenido en fila ${f.filaExcel}. Comprueba Supabase antes de reintentar.`);
        guardados++; claves.add(f.clave);
        if (f.manualId != null) usados.add(f.manualId);
        actualizarFila(f.filaExcel, { guardada: true, aviso: `Guardado como oficial #${data[0].id}` });
      }
      // Se calcula con el resultado de este guardado, sin depender de setState asincrono.
      const restantes = pendientesPrevios.length + elegibles.length - guardados;
      setMensaje(`Guardados: ${guardados}. Omitidos por conflicto: ${omitidos}. ${restantes ? `⚠️ ATENCIÓN: quedan al menos ${restantes} movimientos sin importar. Revisa las filas pendientes antes de cerrar.` : 'Todos los movimientos procesables han sido atendidos.'}`);
    } catch (err) { setError(`${mensajeError(err)} Se guardaron ${guardados} antes del error; no repitas sin volver a analizar.`); }
    finally { bloqueo.current = false; setGuardando(false); }
  }

  // ============================================================
  // SECCION 9. EXPORTACION DE LA VISTA PREVIA
  // Se conserva la exportacion existente, incluyendo el metodo.
  // ============================================================
  function exportarExcel() {
    if (!filas.length) return;
    const datos = filas.map(f => ({ FilaExcel: f.filaExcel, Estado: ({ verde: 'Clasificación segura', amarillo: 'Coincidencia ambigua', rojo: 'Faltan datos obligatorios', gris: 'Duplicado confirmado / excluido', naranja: 'Sin coincidencia' } as Record<Estado, string>)[estado(f)], Metodo: f.metodo,
      FechaOperacion: f.fecha_operacion, FechaValor: f.fecha_valor, Concepto: f.concepto,
      DescripcionBanco: f.descripcion_banco, Referencia: f.referencia,
      Importe: f.importe, Saldo: f.saldo_banco, Categoria: f.categoria,
      Subcategoria: f.subcategoria, Descripcion: f.descripcion, GastoManualID: f.manualId ?? '', Aviso: f.aviso }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(datos), 'Revision');
    XLSX.writeFile(wb, 'Revision_Importacion_Anapurnis.xlsx');
  }

  // ============================================================
  // SECCION 10. PANTALLA DE REVISION Y EDICION
  // Los datos originales bancarios no son editables.
  // ============================================================
  // Etiquetas visibles: nunca mostrar solo el nombre del color.
  const etiquetas: Record<Estado, string> = {
    verde: '🟢 Clasificación segura',
    amarillo: '🟡 Coincidencia ambigua',
    rojo: '🔴 Faltan datos obligatorios',
    gris: '⚪ Duplicado confirmado / excluido',
    naranja: '🟠 Sin coincidencia',
  };
  const colores: Record<Estado, string> = { verde: '#dcfce7', amarillo: '#fef9c3', rojo: '#fee2e2', gris: '#e2e8f0', naranja: '#ffedd5' };
  return <main style={{ color: '#0f172a', minWidth: 0 }}>
    <h1 style={{ fontSize: 25, fontWeight: 750 }}>Importación bancaria inteligente</h1>
    <p style={{ fontSize: 13, color: '#475569' }}>Primero revisa todo el extracto. Solo se guardarán movimientos válidos en gastos_oficiales.</p>
    <div style={panel}>
      <label style={{ display: 'block', fontWeight: 700 }}>Seleccionar Excel bancario (.xlsx / .xls)
        <input type="file" accept=".xlsx,.xls" disabled={cargando || guardando} onChange={e => void cargarExcel(e)} style={{ display: 'block', marginTop: 8 }} />
      </label>
      <p style={{ fontSize: 12, color: '#475569' }}>Identidad bancaria: fecha de operación, importe con signo, concepto, descripción bancaria, referencia y saldo. Nunca fecha de valor.</p>
    </div>
    {cargando && <p role="status">Analizando Excel y consultando Supabase...</p>}
    {error && <p role="alert" style={{ ...panel, background: '#fee2e2', color: '#991b1b' }}>{error}</p>}
    {mensaje && <p role="status" style={{ ...panel, background: '#dcfce7', color: '#166534' }}>{mensaje}</p>}
    {!!filas.length && <>
      <div style={{ ...panel, display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'end' }}>
        <strong>Total: {resumen.total}</strong><strong>Válidos: {resumen.validos}</strong>
        <strong>Pendientes: {resumen.pendientes}</strong><strong>Duplicados oficiales: {resumen.duplicados}</strong>
        <label>Filtrar por estado <select value={filtro} onChange={e => setFiltro(e.target.value as typeof filtro)} style={input}>
          <option value="todos">Todos</option>{(['verde','amarillo','rojo','gris','naranja'] as Estado[]).map(c => <option key={c} value={c}>{etiquetas[c]}</option>)}
        </select></label>
        <button type="button" style={boton} onClick={exportarExcel}>Exportar revisión Excel</button>
      </div>
      <p style={{ fontSize: 13 }}>🟢 Clasificación segura · 🟡 Coincidencia ambigua · 🔴 Faltan datos obligatorios · ⚪ Duplicado confirmado / excluido · 🟠 Sin coincidencia</p>
      <div style={{ overflowX: 'auto', background: '#fff', borderRadius: 12 }}>
        <table style={{ borderCollapse: 'collapse', minWidth: 1550, width: '100%', fontSize: 13 }}>
          <thead><tr style={{ background: '#cbd5e1' }}>
            {['Estado / acción','Fecha operación','Concepto','Descripción banco','Referencia','Importe','Saldo','Categoría','Subcategoría','Descripción editable','Método y coincidencias'].map(h => <th key={h} style={celda}>{h}</th>)}
          </tr></thead>
          <tbody>{visibles.map(f => {
            const e = estado(f), bloqueada = f.guardada || f.duplicadoId != null;
            return <tr key={f.filaExcel} style={{ background: colores[e] }}>
              <td style={celda}><strong>{etiquetas[e]}</strong><br/>Fila {f.filaExcel}<br/>
                {!bloqueada && <label style={{ display: 'block', marginTop: 7 }}><input type="checkbox" checked={f.excluida} onChange={x => actualizarFila(f.filaExcel, { excluida: x.target.checked })}/> Excluir</label>}
              </td>
              <td style={celda}>{f.fecha_operacion}</td><td style={celda}>{f.concepto}</td>
              <td style={{ ...celda, maxWidth: 220, overflowWrap: 'anywhere' }}>{f.descripcion_banco}</td>
              <td style={celda}>{f.referencia}</td><td style={celda}>{dinero(f.importe)}</td><td style={celda}>{dinero(f.saldo_banco)}</td>
              <td style={celda}><select aria-label={`Categoría fila ${f.filaExcel}`} style={input} disabled={bloqueada || f.excluida} value={f.categoria}
                onChange={x => actualizarFila(f.filaExcel, { categoria: x.target.value, subcategoria: '', metodo: 'Manual (editado)' })}>
                <option value="">Seleccionar...</option>{categorias.filter(c => c.activa !== false).map(c => <option key={c.categoria} value={c.categoria}>{c.categoria}</option>)}
              </select></td>
              <td style={celda}><select aria-label={`Subcategoría fila ${f.filaExcel}`} style={input} disabled={bloqueada || f.excluida || !f.categoria} value={f.subcategoria}
                onChange={x => actualizarFila(f.filaExcel, { subcategoria: x.target.value, metodo: 'Manual (editado)' })}>
                <option value="">Seleccionar...</option>{subcategorias.filter(s => s.activa !== false && s.categoria === f.categoria).map(s => <option key={s.subcategoria} value={s.subcategoria}>{s.subcategoria}</option>)}
              </select></td>
              <td style={celda}><textarea aria-label={`Descripción fila ${f.filaExcel}`} rows={2} style={{ ...input, minWidth: 170 }} disabled={bloqueada || f.excluida}
                value={f.descripcion} onChange={x => actualizarFila(f.filaExcel, { descripcion: x.target.value })}/></td>
              <td style={{ ...celda, minWidth: 250 }}><strong>{f.metodo}</strong>{f.aviso && <p style={{ color: '#9a3412' }}>{f.aviso}</p>}
                {!bloqueada && !f.excluida && (f.candidatos.length > 0 || f.reglas.length > 0 || !f.decision) && <div>
                  {f.candidatos.filter(m => !filas.some(o => o.filaExcel !== f.filaExcel && !o.excluida && o.manualId === m.id)).map(m => <button key={`m${m.id}`} type="button" style={mini} onClick={() => usarManual(f, m.id)}>
                    Usar manual #{m.id} · {m.Fecha} · {m.Descripcion || 'Sin descripción'}
                  </button>)}
                  {f.reglas.map(r => <button key={`r${r.id}`} type="button" style={mini} onClick={() => usarRegla(f, r.id)}>
                    Usar recurrente #{r.id} · {r.patron}
                  </button>)}
                  <button type="button" style={mini} onClick={() => sinManual(f)}>Ninguno corresponde / clasificar yo</button>
                </div>}
                {!bloqueada && f.conflicto && <small>Identidad repetida dentro del Excel: se bloquea por seguridad.</small>}
              </td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      <div style={{ ...panel, marginTop: 16 }}>
        <button type="button" style={{ ...boton, background: '#047857', opacity: resumen.validos && !guardando ? 1 : .5 }}
          disabled={guardando || cargando || resumen.validos === 0} onClick={() => void guardarGastos()}>
          {guardando ? 'GUARDANDO...' : `GUARDAR GASTOS (${resumen.validos})`}
        </button>
        <p style={{ fontSize: 12, color: '#475569' }}>Los pendientes siguen en pantalla. Para una protección total frente a dos sesiones simultáneas, configura una restricción UNIQUE sobre identificador_bancario tras revisar los datos existentes.</p>
      </div>
    </>}
  </main>;
}

// ============================================================
// SECCION 11. ESTILOS REUTILIZABLES
// ============================================================
const panel: CSSProperties = { background: '#fff', padding: 16, borderRadius: 12, marginBottom: 14, boxShadow: '0 2px 8px rgba(0,0,0,.06)' };
const celda: CSSProperties = { padding: 10, textAlign: 'left', verticalAlign: 'top', borderBottom: '1px solid #cbd5e1' };
const input: CSSProperties = { display: 'block', width: '100%', boxSizing: 'border-box', minWidth: 140, padding: 8, border: '1px solid #94a3b8', borderRadius: 7, background: '#fff', color: '#0f172a' };
const boton: CSSProperties = { padding: '11px 15px', border: 0, borderRadius: 8, background: '#2563eb', color: '#fff', fontWeight: 700, cursor: 'pointer' };
const mini: CSSProperties = { display: 'block', width: '100%', textAlign: 'left', padding: 7, marginTop: 5, borderRadius: 6, border: '1px solid #94a3b8', background: '#fff', cursor: 'pointer' };
