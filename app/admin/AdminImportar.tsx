'use client';
// ============================================================
// SECCION 1. IMPORTACIONES, TIPOS Y CONFIGURACION
// ============================================================
import { useRef, useState } from 'react';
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
type Estado = 'verde' | 'amarillo' | 'rojo' | 'naranja' | 'gris' | 'conflicto' | 'excluido' | 'guardado';
type BancoExcel = Banco & { filaExcel: number; clave: string };
type Fila = BancoExcel & {
  categoria: string; subcategoria: string; descripcion: string; metodo: string;
  manualId: number | null; candidatos: Manual[]; reglas: Regla[];
  duplicadoId: number | null; conflicto: boolean; excluida: boolean;
  guardada: boolean; decision: boolean; aviso: string;
  conflictoTipo: 'historico' | 'excel' | 'ninguno'; historicos: number[];
  conflictoRevisado: boolean; historicosRevisados: number[];
};
const LOTE = 500;

// ============================================================
// SECCION 2. NORMALIZACION, FECHAS Y SHA-256
// IMPORTANTE: los seis campos y su serializacion deben ser
// identicos a la consulta SQL de migracion incluida aparte.
// ============================================================
function texto(v: unknown): string { return v == null ? '' : String(v).trim(); }
function normalizar(v: unknown): string {
  return texto(v).normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleUpperCase('es');
}
function normalizarSHA(v: unknown): string {
  return texto(v).replace(/\s+/g, ' ').toUpperCase();
}
function centimos(n: number): number { return Math.round(n * 100); }
function dinero(n: number): string {
  return n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
}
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
  return Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
}
function datosParaSHA(b: Banco): string {
  const campos = [
    b.fecha_operacion || '', normalizarSHA(b.concepto),
    normalizarSHA(b.descripcion_banco), normalizarSHA(b.referencia),
    Number.isFinite(b.importe) ? b.importe.toFixed(2) : '',
    Number.isFinite(b.saldo_banco) ? b.saldo_banco.toFixed(2) : '',
  ];
  // PostgreSQL json_build_array(text...)::text utiliza coma + espacio.
  return '[' + campos.map(x => JSON.stringify(x)).join(', ') + ']';
}
async function generarSHA256(b: Banco): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('SHA-256 requiere HTTPS o localhost.');
  const bytes = new TextEncoder().encode(datosParaSHA(b));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('');
}
function dias(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000;
}
function mensajeError(e: unknown): string { return e instanceof Error ? e.message : 'Error desconocido.'; }

// ============================================================
// SECCION 3. LECTURA PAGINADA COMPLETA DE SUPABASE
// ============================================================
type Tabla = 'gastos' | 'gastos_oficiales' | 'conceptos_recurrentes' | 'categorias_carpetas' | 'subcategorias_carpetas';
async function leerTodo<T>(tabla: Tabla): Promise<T[]> {
  const acumulado: T[] = [];
  for (let desde = 0; ; desde += LOTE) {
    const { data, error } = await supabase.from(tabla).select('*')
      .order(tabla === 'categorias_carpetas' ? 'categoria' : 'id', { ascending: true })
      .range(desde, desde + LOTE - 1);
    if (error) throw new Error(`No se pudo leer ${tabla}: ${error.message}`);
    const bloque = (data ?? []) as T[];
    acumulado.push(...bloque);
    if (bloque.length < LOTE) break;
  }
  return acumulado;
}

// ============================================================
// SECCION 4. DUPLICADOS SHA-256 Y CONCILIACION MANUAL
// El identificador bancario es la comprobacion principal.
// Para historicos de formato diferente, fecha+importe+saldo
// es una ALERTA de revision, nunca un duplicado automatico.
// ============================================================
function candidatosHistoricos(b: Banco, oficiales: Oficial[]): Oficial[] {
  return oficiales.filter(o => o.fecha_operacion === b.fecha_operacion &&
    Number.isFinite(Number(o.importe)) && Number.isFinite(Number(o.saldo_banco)) &&
    centimos(Number(o.importe)) === centimos(b.importe) &&
    centimos(Number(o.saldo_banco)) === centimos(b.saldo_banco));
}
function analizar(bancos: BancoExcel[], manuales: Manual[], oficiales: Oficial[], reglas: Regla[]): Fila[] {
  const porHash = new Map<string, Oficial[]>();
  const vinculados = new Set(oficiales.filter(o => o.gasto_manual_id != null).map(o => Number(o.gasto_manual_id)));
  for (const o of oficiales) {
    const k = (o.identificador_bancario ?? '').toLowerCase();
    if (/^[0-9a-f]{64}$/.test(k)) porHash.set(k, [...(porHash.get(k) ?? []), o]);
  }
  const grupos = new Map<string, number>();
  for (const b of bancos) grupos.set(b.clave, (grupos.get(b.clave) ?? 0) + 1);
  const propuestas = bancos.map(b => {
    const duplicados = porHash.get(b.clave) ?? [];
    const posibleHistorico = duplicados.length ? [] : candidatosHistoricos(b, oficiales);
    const repetidoExcel = (grupos.get(b.clave) ?? 0) > 1;
    const conflicto = repetidoExcel || posibleHistorico.length > 0;
    const conflictoTipo: Fila['conflictoTipo'] = repetidoExcel ? 'excel' : posibleHistorico.length ? 'historico' : 'ninguno';
    const candidatos = manuales.filter(m => !vinculados.has(m.id) && fechaValida(m.Fecha ?? '') &&
      m.Importe != null && Number.isFinite(Number(m.Importe)) &&
      centimos(Number(m.Importe)) === centimos(b.importe) && dias(m.Fecha!, b.fecha_operacion) <= 7)
      .sort((a, c) => dias(a.Fecha!, b.fecha_operacion) - dias(c.Fecha!, b.fecha_operacion));
    const coincidencias = reglas.filter(r => r.activa !== false && normalizar(r.patron) &&
      `${normalizar(b.concepto)} ${normalizar(b.descripcion_banco)}`.includes(normalizar(r.patron)))
      .sort((a, c) => Number(a.prioridad ?? 100) - Number(c.prioridad ?? 100));
      const ambigua = candidatos.length > 1 ||  (candidatos.length === 0 && coincidencias.length > 1);
      // Si existe un unico gasto manual, se selecciona automaticamente,
      // aunque tambien exista una regla recurrente.
      const manual = candidatos.length === 1 ? candidatos[0] : null;
      // La regla recurrente solo se aplica cuando no hay manuales.
      const regla = candidatos.length === 0 && coincidencias.length === 1  ? coincidencias[0]: null;
      const aviso = duplicados.length ? `Duplicado oficial #${duplicados[0].id}` :
      posibleHistorico.length ? `Posible histórico #${posibleHistorico.map(o => o.id).join(', #')}: misma fecha, importe y saldo. Revisar antes de importar.` :
      (grupos.get(b.clave) ?? 0) > 1 ? 'Huella repetida dentro del Excel. Revisar.' :
      ambigua ? 'Selecciona la propuesta adecuada.' : '';
    return {
      ...b, categoria: manual?.Categoria ?? regla?.categoria ?? '',
      subcategoria: manual?.Subcategoria ?? regla?.subcategoria ?? '',
      descripcion: manual?.Descripcion ?? regla?.descripcion ?? '',
      metodo: manual ? `Manual #${manual.id}` : regla ? `Recurrente #${regla.id}` : 'Sin clasificar',
      manualId: manual?.id ?? null, candidatos, reglas: coincidencias,
      duplicadoId: duplicados.length ? duplicados[0].id : null,
      conflicto, conflictoTipo, historicos: posibleHistorico.map(o => o.id),
      conflictoRevisado: false, historicosRevisados: [],
      excluida: false, guardada: false, decision: !ambigua,
      aviso,
    };
  });
  const uso = new Map<number, number>();
  for (const f of propuestas) if (f.manualId != null) uso.set(f.manualId, (uso.get(f.manualId) ?? 0) + 1);
  return propuestas.map(f => f.manualId != null && (uso.get(f.manualId) ?? 0) > 1
    ? { ...f, manualId: null, metodo: 'Sin clasificar', categoria: '', subcategoria: '', descripcion: '',
        decision: false, aviso: 'El mismo gasto manual coincide con varias filas. Selecciona uno.' }
    : f);
}

// ============================================================
// SECCION 5. ESTADOS, COLORES Y VALIDACION DE CLASIFICACION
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
  // La clasificación y el vínculo manual son independientes.
  // Tres campos completos bastan aunque existan varias propuestas.
  function clasificacionValida(f: Fila): boolean {
    return !!f.descripcion.trim() &&
      categorias.some(c => c.categoria === f.categoria && c.activa !== false) &&
      subcategorias.some(s => s.categoria === f.categoria &&
        s.subcategoria === f.subcategoria && s.activa !== false);
  }
  function conflictoPendiente(f: Fila): boolean {
    return f.conflicto && !(f.conflictoTipo === 'historico' && f.conflictoRevisado);
  }
  function estado(f: Fila): Estado {
    if (f.duplicadoId != null) return 'rojo';
    if (f.guardada) return 'guardado';
    if (f.excluida) return 'excluido';
    if (conflictoPendiente(f)) return 'conflicto';
    if (f.manualId != null && filas.some(o => o.filaExcel !== f.filaExcel && !o.excluida && !o.guardada && o.manualId === f.manualId)) return 'conflicto';
    return clasificacionValida(f) ? 'verde' : 'naranja';
  }
  function validaParaGuardar(f: Fila): boolean {
    return estado(f) === 'verde';
  }
  const resumen = {
    total: filas.length,
    validos: filas.filter(validaParaGuardar).length,
    pendientes: filas.filter(f => estado(f) === 'naranja').length,
    conflictos: filas.filter(f => estado(f) === 'conflicto').length,
    excluidos: filas.filter(f => estado(f) === 'excluido').length,
    duplicados: filas.filter(f => estado(f) === 'rojo').length,
    guardados: filas.filter(f => estado(f) === 'guardado').length,
  };
  const [filtro, setFiltro] = useState<'todos' | Estado>('todos');
  const [abiertos, setAbiertos] = useState<number[]>([]);
  const [textosAbiertos, setTextosAbiertos] = useState<number[]>([]);
  const visibles = filas.filter(f => filtro === 'todos' || estado(f) === filtro);
  function actualizarFila(n: number, cambios: Partial<Fila>) {
    setFilas(prev => prev.map(f => f.filaExcel === n ? { ...f, ...cambios } : f));
  }
  function alternar(n: number, lista: number[], setter: (x: number[]) => void) {
    setter(lista.includes(n) ? lista.filter(x => x !== n) : [...lista, n]);
  }
  function siguientePendiente() {
    const f = filas.find(x => estado(x) === 'naranja' || estado(x) === 'conflicto');
    if (!f) { setMensaje('No quedan movimientos pendientes de revisión.'); return; }
    setFiltro('todos');
    window.setTimeout(() => {
      const elemento = document.getElementById(`importar-fila-${f.filaExcel}`);
      elemento?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      elemento?.querySelector<HTMLElement>('select,textarea,button')?.focus({ preventScroll: true });
    }, 30);
  }
  // Revisión explícita de una posible coincidencia histórica.
  // No permite ignorar hashes duplicados ni huellas repetidas en Excel.
  function confirmarHistoricoNuevo(f: Fila) {
    if (f.conflictoTipo !== 'historico' || f.duplicadoId != null) return;
    if (!window.confirm(`La fila ${f.filaExcel} coincide en fecha, importe y saldo con ${f.historicos.join(', ')}. ¿Has comprobado que es otra operación bancaria distinta?`)) return;
    actualizarFila(f.filaExcel, { conflictoRevisado: true,
      historicosRevisados: [...f.historicos],
      aviso: 'Posible histórico revisado: confirmado como operación distinta.' });
  }
  // ============================================================
  // SECCION 6. LECTURA DE EXCEL, GENERACION SHA Y COMPARACION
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
      if (cabecera < 0) throw new Error('No se encontraron las siete columnas bancarias de Ibercaja.');
      const indices = nombres.map(n => matriz[cabecera].findIndex(c => normalCabecera(c) === n));
      const bancos: BancoExcel[] = [];
      for (let i = cabecera + 1; i < matriz.length; i++) {
        const row = matriz[i];
        if (!row || row.every(c => texto(c) === '')) continue;
        const [op, val, con, des, ref, imp, sal] = indices.map(j => row[j]);
        const b: Banco = { fecha_operacion: fechaSQL(op), fecha_valor: fechaSQL(val),
          concepto: texto(con), descripcion_banco: texto(des), referencia: texto(ref),
          importe: numero(imp), saldo_banco: numero(sal) };
        if (!fechaValida(b.fecha_operacion) || (b.fecha_valor && !fechaValida(b.fecha_valor)) ||
          !Number.isFinite(b.importe) || !Number.isFinite(b.saldo_banco) ||
          Math.abs(b.importe * 100 - Math.round(b.importe * 100)) > 1e-6 ||
          Math.abs(b.saldo_banco * 100 - Math.round(b.saldo_banco * 100)) > 1e-6 ||
          !b.concepto) throw new Error(`Datos bancarios inválidos en fila ${i + 1}.`);
        bancos.push({ ...b, filaExcel: i + 1, clave: await generarSHA256(b) });
      }
      if (!bancos.length) throw new Error('No hay movimientos en el Excel.');
      const [manuales, oficiales, reglas, cats, subs] = await Promise.all([
        leerTodo<Manual>('gastos'), leerTodo<Oficial>('gastos_oficiales'),
        leerTodo<Regla>('conceptos_recurrentes'), leerTodo<Categoria>('categorias_carpetas'),
        leerTodo<Subcategoria>('subcategorias_carpetas'),
      ]);
      setCategorias(cats); setSubcategorias(subs);
      setFilas(analizar(bancos, manuales, oficiales, reglas));
      setMensaje('Análisis SHA-256 terminado. Revisa las filas antes de guardar.');
    } catch (err) { setError(mensajeError(err)); setFilas([]); }
    finally { bloqueo.current = false; setCargando(false); }
  }

  // ============================================================
  // SECCION 7. ELECCION DE GASTO MANUAL O REGLA RECURRENTE
  // ============================================================
  function usarManual(f: Fila, id: number) {
    if (filas.some(o => o.filaExcel !== f.filaExcel && !o.excluida && o.manualId === id)) {
      setError(`El gasto manual #${id} ya está seleccionado en otra fila.`); return;
    }
    const m = f.candidatos.find(c => c.id === id);
    if (!m) return;
    actualizarFila(f.filaExcel, { categoria: m.Categoria ?? '', subcategoria: m.Subcategoria ?? '',
      descripcion: m.Descripcion ?? '', manualId: id, metodo: `Manual #${id}`, decision: true });
    setError('');
  }
  function usarRegla(f: Fila, id: number) {
    const r = f.reglas.find(c => c.id === id);
    if (!r) return;
    actualizarFila(f.filaExcel, { categoria: r.categoria, subcategoria: r.subcategoria,
      descripcion: r.descripcion ?? '', manualId: null, metodo: `Recurrente #${id}`, decision: true });
  }
  function sinManual(f: Fila) {
    actualizarFila(f.filaExcel, { manualId: null, metodo: 'Manual (sin vínculo)', decision: true,
      aviso: f.conflicto ? f.aviso : 'Clasificación elegida manualmente. Comprueba categoría y subcategoría.' });
  }

  // ============================================================
  // SECCION 8. GUARDADO CON RECONSULTA POR IDENTIFICADOR BANCARIO
  // La restriccion UNIQUE de PostgreSQL impide carreras simultaneas.
  // ============================================================
  async function guardarGastos() {
    if (bloqueo.current) return;
    const elegibles = filas.filter(validaParaGuardar);
    if (!elegibles.length) { setError('No hay movimientos válidos para guardar.'); return; }
    const pendientes = filas.filter(f => !f.guardada && !f.excluida && f.duplicadoId == null && !validaParaGuardar(f)).length;
    if (!window.confirm(`Se guardarán hasta ${elegibles.length} movimientos. ${pendientes} quedarán pendientes. ¿Continuar?`)) return;
    bloqueo.current = true; setGuardando(true); setError(''); setMensaje('');
    let guardados = 0, omitidos = 0;
    try {
      const oficiales = await leerTodo<Oficial>('gastos_oficiales');
      const claves = new Set(oficiales.map(o => (o.identificador_bancario ?? '').toLowerCase()));
      const vinculados = new Set(oficiales.filter(o => o.gasto_manual_id != null).map(o => Number(o.gasto_manual_id)));
      const usados = new Set<number>();
      for (const f of elegibles) {
        if (claves.has(f.clave)) {
          omitidos++; actualizarFila(f.filaExcel, { conflicto: true, aviso: 'Identificador bancario ya existente.' }); continue;
        }
        if (f.manualId != null && (vinculados.has(f.manualId) || usados.has(f.manualId))) {
          omitidos++; actualizarFila(f.filaExcel, { conflicto: true, aviso: 'Gasto manual ya vinculado.' }); continue;
        }
        // Compatibilidad con historicos cuyo SHA no coincide por diferencias de origen.
        const { data: parecidos, error: ep } = await supabase.from('gastos_oficiales')
          .select('id,importe,saldo_banco').eq('fecha_operacion', f.fecha_operacion)
          .eq('importe', f.importe).eq('saldo_banco', f.saldo_banco);
        if (ep) throw new Error('No se pudieron revisar los movimientos históricos.');
        const idsParecidos = (parecidos ?? []).map(x => x.id).sort((a,b) => a-b);
        const revisados = [...f.historicosRevisados].sort((a,b) => a-b);
        const revisionValida = f.conflictoTipo === 'historico' && f.conflictoRevisado &&
          idsParecidos.length === revisados.length && idsParecidos.every((id,i) => id === revisados[i]);
        if (idsParecidos.length && !revisionValida) {
          omitidos++; actualizarFila(f.filaExcel, { conflicto: true,
            aviso: 'Posible histórico con misma fecha, importe y saldo. Revisar manualmente.' }); continue;
        }
        const { data: duplicado, error: ed } = await supabase.from('gastos_oficiales')
          .select('id').eq('identificador_bancario', f.clave).limit(1);
        if (ed) throw new Error('No se pudo comprobar el identificador bancario.');
        if (duplicado?.length) {
          omitidos++; claves.add(f.clave);
          actualizarFila(f.filaExcel, { duplicadoId: duplicado[0].id, aviso: `Duplicado oficial #${duplicado[0].id}` });
          continue;
        }
        if (f.manualId != null) {
          const { data: rel, error: er } = await supabase.from('gastos_oficiales')
            .select('id').eq('gasto_manual_id', f.manualId).limit(1);
          if (er) throw new Error('No se pudo verificar el vínculo manual.');
          if (rel?.length) { omitidos++; actualizarFila(f.filaExcel, { conflicto: true, aviso: 'Gasto manual ya vinculado.' }); continue; }
        }
        const payload = {
          fecha_operacion: f.fecha_operacion, fecha_valor: f.fecha_valor || null,
          concepto: f.concepto, descripcion_banco: f.descripcion_banco,
          referencia: f.referencia || null, importe: f.importe, saldo_banco: f.saldo_banco,
          categoria: f.categoria, subcategoria: f.subcategoria, descripcion: f.descripcion.trim(),
          gasto_manual_id: f.manualId, identificador_bancario: f.clave, estado_revision: 'revisado',
        };
        const { data, error: insertError } = await supabase.from('gastos_oficiales').insert(payload).select('id');
        if (insertError?.code === '23505') {
          omitidos++; actualizarFila(f.filaExcel, { conflicto: true, aviso: 'Duplicado o vínculo detectado por Supabase.' }); continue;
        }
        if (insertError || data?.length !== 1) throw new Error(`Error al guardar fila ${f.filaExcel}. Revisa Supabase antes de repetir.`);
        guardados++; claves.add(f.clave);
        if (f.manualId != null) usados.add(f.manualId);
        actualizarFila(f.filaExcel, { guardada: true, aviso: `Guardado como oficial #${data[0].id}` });
      }
      setMensaje(`Guardados: ${guardados}. Omitidos: ${omitidos}. Pendientes previos: ${pendientes}.`);
    } catch (err) {
      setError(`${mensajeError(err)} Se guardaron ${guardados} antes del error. Vuelve a cargar el Excel antes de reintentar.`);
    } finally { bloqueo.current = false; setGuardando(false); }
  }

  // ============================================================
  // SECCION 9. EXPORTACION DE REVISION Y DIAGNOSTICO SHA
  // ============================================================
  function exportarExcel() {
    if (!filas.length) return;
    const datos = filas.map(f => ({
      FilaExcel: f.filaExcel, Estado: estado(f), Metodo: f.metodo,
      FechaOperacion: f.fecha_operacion, FechaValor: f.fecha_valor,
      Concepto: f.concepto, DescripcionBanco: f.descripcion_banco,
      Referencia: f.referencia, Importe: f.importe, Saldo: f.saldo_banco,
      IdentificadorBancario: f.clave, Categoria: f.categoria,
      Subcategoria: f.subcategoria, Descripcion: f.descripcion,
      GastoManualID: f.manualId ?? '', Aviso: f.aviso,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(datos), 'Revision');
    XLSX.writeFile(wb, 'Revision_Importacion_Anapurnis.xlsx');
  }

  // ============================================================
  // SECCION 10. PANTALLA DE REVISION, EDICION Y GUARDADO
  // ============================================================
  const etiquetas: Record<Estado, string> = {
    verde: '🟢 Válido', amarillo: '🟡 Propuesta manual',
    rojo: '🔴 Duplicado', naranja: '🟠 Pendiente', gris: '⚪ Excluido',
    conflicto: '🟡 Conflicto bancario', excluido: '⚪ Excluido', guardado: '🔵 Guardado',
  };
  const colores: Record<Estado, string> = {
    verde: '#dcfce7', amarillo: '#fef9c3', rojo: '#fee2e2',
    naranja: '#ffedd5', gris: '#e2e8f0', conflicto: '#fef9c3',
    excluido: '#e2e8f0', guardado: '#dbeafe',
  };
  const tarjetas: { clave: 'verde'|'naranja'|'conflicto'|'excluido'|'rojo'; valor: number }[] = [
    { clave: 'verde', valor: resumen.validos }, { clave: 'naranja', valor: resumen.pendientes },
    { clave: 'conflicto', valor: resumen.conflictos }, { clave: 'excluido', valor: resumen.excluidos },
    { clave: 'rojo', valor: resumen.duplicados },
  ];
  return <main style={{ color: '#0f172a', minWidth: 0 }}>
    <h1 style={{ fontSize: 25, fontWeight: 750 }}>Importación bancaria inteligente</h1>
    <p style={{ fontSize: 13, color: '#475569' }}>Identificación SHA-256 y revisión de movimientos antes del guardado.</p>
    <div style={panel}>
      <label style={{ display: 'block', fontWeight: 700 }}>Seleccionar Excel bancario (.xlsx / .xls)
        <input type="file" accept=".xlsx,.xls" disabled={cargando || guardando}
          onChange={e => void cargarExcel(e)} style={{ display: 'block', marginTop: 8 }} />
      </label>
      <p style={{ fontSize: 12, color: '#475569' }}>
        SHA-256: fecha operación, concepto, descripción banco, referencia, importe y saldo. Fecha valor excluida.
      </p>
    </div>
    {cargando && <p role="status">Analizando Excel y consultando Supabase...</p>}
    {error && <p role="alert" style={{ ...panel, background: '#fee2e2', color: '#991b1b' }}>{error}</p>}
    {mensaje && <p role="status" style={{ ...panel, background: '#dcfce7', color: '#166534' }}>{mensaje}</p>}
    {!!filas.length && <>
      {/* SECCION 10.1. TARJETAS INTERACTIVAS Y NAVEGACION */}
      <section style={{ ...panel, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <strong>Total: {resumen.total}</strong>
        {tarjetas.map(t => <button key={t.clave} type="button" aria-pressed={filtro === t.clave}
          onClick={() => setFiltro(filtro === t.clave ? 'todos' : t.clave)}
          style={{ ...boton, background: colores[t.clave], color: '#0f172a',
            border: filtro === t.clave ? '2px solid #2563eb' : '2px solid #cbd5e1' }}>
          {etiquetas[t.clave]}: {t.valor}
        </button>)}
        <button type="button" style={boton} onClick={() => setFiltro('todos')}>Mostrar todos</button>
        <button type="button" style={boton} onClick={siguientePendiente}>Ir al siguiente pendiente</button>
        <button type="button" style={boton} onClick={exportarExcel}>Exportar revisión Excel</button>
        {resumen.guardados > 0 && <strong>Guardados: {resumen.guardados}</strong>}
      </section>
      {/* SECCION 10.2. TABLA COMPACTA, CABECERA FIJA Y CAMPOS EDITABLES */}
      <div style={{ overflow: 'auto', maxHeight: '70vh', background: '#fff', borderRadius: 12 }}>
        <table style={{ borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed', minWidth: 1850, width: '100%', fontSize: 12 }}>
          <colgroup>
            {[112,104,132,170,260,110,105,110,150,160,205,232].map((w,i) => <col key={i} style={{width:w}} />)}
          </colgroup>
          <thead><tr>
            {['Estado / acción','Fecha operación','Fecha valor','Concepto','Descripción banco','Referencia','Importe','Saldo','Categoría','Subcategoría','Descripción editable','Método y coincidencias'].map(h =>
              <th key={h} style={{ ...celda, position: 'sticky', top: 0, zIndex: 2,
                background: '#cbd5e1', fontWeight: 700 }}>{h}</th>)}
          </tr></thead>
          <tbody>{visibles.map(f => {
            const e = estado(f), bloqueada = f.guardada || f.duplicadoId != null;
            const tienePropuestas = f.candidatos.length > 0 || f.reglas.length > 0;
            const mostrar = abiertos.includes(f.filaExcel);
            const largo = textosAbiertos.includes(f.filaExcel);
            return <tr id={`importar-fila-${f.filaExcel}`} key={f.filaExcel} style={{ background: colores[e] }}>
              <td style={celda}><strong>{etiquetas[e]}</strong><div>Fila {f.filaExcel}</div>
                {!bloqueada && <label style={{ display: 'block', marginTop: 4 }}>
                  <input type="checkbox" checked={f.excluida} onChange={x => actualizarFila(f.filaExcel, { excluida: x.target.checked })}/> Excluir
                </label>}
              </td>
              <td style={celda}>{f.fecha_operacion}</td>
              <td style={celda}><input aria-label={`Fecha valor fila ${f.filaExcel}`} type="date" className="importar-editable" style={{...input, minWidth:0}}
                disabled={bloqueada || f.excluida} value={f.fecha_valor}
                onChange={x => actualizarFila(f.filaExcel, { fecha_valor: x.target.value })}/></td>
              <td style={{...celda, overflowWrap:'anywhere'}}>{f.concepto}</td>
              <td style={celda}>
                <div style={largo ? {overflowWrap:'anywhere'} : {display:'-webkit-box', WebkitBoxOrient:'vertical', WebkitLineClamp:2, overflow:'hidden', overflowWrap:'anywhere'}}>{f.descripcion_banco}</div>
                {f.descripcion_banco.length > 65 && <button type="button" style={enlace} onClick={() => alternar(f.filaExcel,textosAbiertos,setTextosAbiertos)}>{largo?'Ver menos':'Ver más'}</button>}
              </td>
              <td style={{...celda,overflowWrap:'anywhere'}}>{f.referencia}</td>
              <td style={{...celda,whiteSpace:'nowrap',textAlign:'right'}}>{dinero(f.importe)}</td>
              <td style={{...celda,whiteSpace:'nowrap',textAlign:'right'}}>{dinero(f.saldo_banco)}</td>
              <td style={celda}><select aria-label={`Categoría fila ${f.filaExcel}`} className="importar-editable" style={{...input,minWidth:0}} disabled={bloqueada || f.excluida} value={f.categoria}
                onChange={x => actualizarFila(f.filaExcel, { categoria: x.target.value, subcategoria: '', metodo: 'Manual (editado)' })}>
                <option value="">Seleccionar...</option>{categorias.filter(c => c.activa !== false).map(c => <option key={c.categoria} value={c.categoria}>{c.categoria}</option>)}
              </select></td>
              <td style={celda}><select aria-label={`Subcategoría fila ${f.filaExcel}`} className="importar-editable" style={{...input,minWidth:0}} disabled={bloqueada || f.excluida || !f.categoria} value={f.subcategoria}
                onChange={x => actualizarFila(f.filaExcel, { subcategoria: x.target.value, metodo: 'Manual (editado)' })}>
                <option value="">Seleccionar...</option>{subcategorias.filter(s => s.activa !== false && s.categoria === f.categoria).map(s => <option key={s.subcategoria} value={s.subcategoria}>{s.subcategoria}</option>)}
              </select></td>
              <td style={celda}><textarea aria-label={`Descripción fila ${f.filaExcel}`} className="importar-editable" rows={2} style={{...input,minWidth:0,resize:'vertical'}} disabled={bloqueada || f.excluida}
                value={f.descripcion} onChange={x => actualizarFila(f.filaExcel, { descripcion: x.target.value })}/></td>
              <td style={celda}><strong>{f.metodo}</strong>
                {f.aviso && <p style={{color:'#92400e',margin:'4px 0',overflowWrap:'anywhere'}}>{f.aviso}</p>}
                {f.manualId != null && !bloqueada && <button type="button" style={enlace} onClick={() => sinManual(f)}>Quitar vínculo manual #{f.manualId}</button>}
                {tienePropuestas && !bloqueada && !f.excluida && <button type="button" style={mini} aria-expanded={mostrar}
                  onClick={() => alternar(f.filaExcel,abiertos,setAbiertos)}>{mostrar?'Ocultar coincidencias':`Ver coincidencias (${f.candidatos.length+f.reglas.length})`}</button>}
                {mostrar && !bloqueada && !f.excluida && <div>
                  {f.candidatos.map(m => <button key={`m${m.id}`} type="button" style={mini} onClick={() => usarManual(f,m.id)}>
                    Usar manual #{m.id} · {m.Fecha} · {m.Descripcion || 'Sin descripción'}
                  </button>)}
                  {f.reglas.map(r => <button key={`r${r.id}`} type="button" style={mini} onClick={() => usarRegla(f,r.id)}>
                    Usar recurrente #{r.id} · {r.patron}
                  </button>)}
                  <button type="button" style={mini} onClick={() => sinManual(f)}>Clasificar sin vínculo manual</button>
                </div>}
                {f.conflictoTipo === 'historico' && !f.conflictoRevisado && !bloqueada && !f.excluida &&
                  <button type="button" style={{...mini,background:'#fef3c7'}} onClick={() => confirmarHistoricoNuevo(f)}>
                    Revisé los históricos: es otro movimiento
                  </button>}
                {f.conflictoTipo === 'excel' && <small>Huella repetida dentro del archivo. Excluir las filas repetidas y recargar un extracto corregido.</small>}
              </td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      <style>{`.importar-editable:focus { outline: 2px solid #2563eb; outline-offset: 1px; border-color: #2563eb !important; box-shadow: 0 0 0 3px #bfdbfe; }`}</style>
      <div style={{ ...panel, marginTop: 16 }}>
        <button type="button" style={{ ...boton, background: '#047857', opacity: resumen.validos && !guardando ? 1 : .5 }}
          disabled={guardando || cargando || resumen.validos === 0} onClick={() => void guardarGastos()}>
          {guardando ? 'GUARDANDO...' : `GUARDAR GASTOS (${resumen.validos})`}
        </button>
        <p style={{ fontSize: 12, color: '#475569' }}>Los duplicados y posibles históricos se excluyen. Se requiere índice UNIQUE en Supabase para evitar duplicados simultáneos.</p>
      </div>
    </>}
  </main>;
}

// ============================================================
// SECCION 11. ESTILOS REUTILIZABLES
// ============================================================
const panel: CSSProperties = { background: '#fff', padding: 16, borderRadius: 12, marginBottom: 14, boxShadow: '0 2px 8px rgba(0,0,0,.06)' };
const celda: CSSProperties = { padding: '7px 8px', textAlign: 'left', verticalAlign: 'top', borderBottom: '1px solid #cbd5e1' };
const input: CSSProperties = { display: 'block', width: '100%', boxSizing: 'border-box', minWidth: 0, padding: 6, border: '1px solid #94a3b8', borderRadius: 7, background: '#fff', color: '#0f172a' };
const boton: CSSProperties = { padding: '11px 15px', border: 0, borderRadius: 8, background: '#2563eb', color: '#fff', fontWeight: 700, cursor: 'pointer' };
const enlace: CSSProperties = {border:0,background:'transparent',color:'#1d4ed8',cursor:'pointer',padding:'3px 0',textDecoration:'underline',textAlign:'left'};
const mini: CSSProperties = { display: 'block', width: '100%', textAlign: 'left', padding: 7, marginTop: 5, borderRadius: 6, border: '1px solid #94a3b8', background: '#fff', cursor: 'pointer' };
