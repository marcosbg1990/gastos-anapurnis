"use client";

// ============================================================
// SECCIÓN 1. IMPORTACIONES, TIPOS Y ACCESOS DIRECTOS
// ============================================================
import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";

type Props = { usuario: string };
type CategoriaBD = { categoria: string; orden: number | null };
type SubcategoriaBD = { categoria: string; subcategoria: string; orden: number | null };
type Acceso = { etiqueta: string; icono: string; categoria: string; subcategoria: string; descripcion: string };

const ACCESOS: Acceso[] = [
  { etiqueta: "Supermercado", icono: "🛒", categoria: "COMIDA", subcategoria: "Supermercado", descripcion: "Supermercado" },
  { etiqueta: "Restaurante", icono: "🍽️", categoria: "OCIO", subcategoria: "Restaurante", descripcion: "Restaurante" },
  { etiqueta: "Peajes", icono: "🚗", categoria: "GENERAL", subcategoria: "Peajes", descripcion: "Peajes" },
  { etiqueta: "Cafés", icono: "☕", categoria: "GENERAL", subcategoria: "Cafés", descripcion: "Cafés" },
  { etiqueta: "Gasolina", icono: "⛽", categoria: "GENERAL", subcategoria: "Gasolina", descripcion: "Gasolina" },
  { etiqueta: "Farmacia", icono: "💊", categoria: "GENERAL", subcategoria: "Farmacia", descripcion: "Farmacia" },
];

// Fecha local, para evitar el cambio de día por UTC.
function fechaLocal(): string {
  const hoy = new Date();
  const y = hoy.getFullYear();
  const m = String(hoy.getMonth() + 1).padStart(2, "0");
  const d = String(hoy.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export default function IntroducirGasto({ usuario }: Props) {
  // ============================================================
  // SECCIÓN 2. ESTADOS DEL FORMULARIO
  // ============================================================
  const [esIngreso, setEsIngreso] = useState(false);
  const [fecha, setFecha] = useState(fechaLocal);
  const [importe, setImporte] = useState("");
  const [categoria, setCategoria] = useState("");
  const [subcategoria, setSubcategoria] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [categoriasBD, setCategoriasBD] = useState<CategoriaBD[]>([]);
  const [subcategoriasBD, setSubcategoriasBD] = useState<SubcategoriaBD[]>([]);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState("");
  const [errorFormulario, setErrorFormulario] = useState("");
  const bloqueoGuardado = useRef(false);

  // ============================================================
  // SECCIÓN 3. CARGA DE CATEGORÍAS ACTIVAS DESDE SUPABASE
  // Se consultan tablas existentes, sin usar lib/categorias.ts.
  // ============================================================
  useEffect(() => {
    let activo = true;
    async function cargarCatalogo() {
      setCargando(true);
      setErrorFormulario("");
      const [respuestaCategorias, respuestaSubcategorias] = await Promise.all([
        supabase.from("categorias_carpetas").select("categoria,orden").eq("activa", true).order("orden", { ascending: true }),
        supabase.from("subcategorias_carpetas").select("categoria,subcategoria,orden").eq("activa", true).order("orden", { ascending: true }),
      ]);
      if (!activo) return;
      if (respuestaCategorias.error || respuestaSubcategorias.error) {
        console.error("Error cargando categorías", respuestaCategorias.error, respuestaSubcategorias.error);
        setCategoriasBD([]);
        setSubcategoriasBD([]);
        setErrorFormulario("No se han podido cargar las categorías de Supabase. No se puede guardar.");
      } else {
        setCategoriasBD(respuestaCategorias.data ?? []);
        setSubcategoriasBD(respuestaSubcategorias.data ?? []);
      }
      setCargando(false);
    }
    void cargarCatalogo();
    return () => { activo = false; };
  }, []);

  const subcategoriasDisponibles = subcategoriasBD.filter((s) => s.categoria === categoria);
  const categoriaValida = categoriasBD.some((c) => c.categoria === categoria);
  const subcategoriaValida = subcategoriasDisponibles.some((s) => s.subcategoria === subcategoria);

  // ============================================================
  // SECCIÓN 4. SELECCIÓN Y ACCESOS DIRECTOS
  // Cada botón rellena categoría, subcategoría y descripción.
  // ============================================================
  function cambiarCategoria(valor: string) {
    setCategoria(valor);
    setSubcategoria("");
    setErrorFormulario("");
    setMensaje("");
  }

  function aplicarAcceso(acceso: Acceso) {
    if (!categoriasBD.some((c) => c.categoria === acceso.categoria) ||
        !subcategoriasBD.some((s) => s.categoria === acceso.categoria && s.subcategoria === acceso.subcategoria)) return;
    setCategoria(acceso.categoria);
    setSubcategoria(acceso.subcategoria);
    setDescripcion(acceso.descripcion);
    setEsIngreso(false);
    setErrorFormulario("");
    setMensaje("");
  }

  // ============================================================
  // SECCIÓN 5. VALIDACIONES Y GUARDADO EXCLUSIVO EN gastos
  // Reconsulta Supabase justo antes de insertar.
  // ============================================================
  async function guardarGasto() {
    if (bloqueoGuardado.current) return;
    bloqueoGuardado.current = true;
    setGuardando(true);
    setErrorFormulario("");
    setMensaje("");
    try {
      if (usuario !== "Ana" && usuario !== "Marcos") throw new Error("Inicia sesión como Ana o Marcos.");
      const fechaDate = new Date(`${fecha}T12:00:00`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(fechaDate.getTime()) ||
          `${fechaDate.getFullYear()}-${String(fechaDate.getMonth() + 1).padStart(2, "0")}-${String(fechaDate.getDate()).padStart(2, "0")}` !== fecha) {
        throw new Error("Selecciona una fecha válida.");
      }
      const textoImporte = importe.trim().replace(",", ".");
      if (!/^\d+(?:\.\d{1,2})?$/.test(textoImporte)) throw new Error("Introduce un importe válido, con hasta dos decimales.");
      const valor = Number(textoImporte);
      if (!Number.isFinite(valor) || valor <= 0) throw new Error("El importe debe ser mayor que cero.");
      if (cargando || !categoriaValida || !subcategoriaValida) throw new Error("Selecciona una categoría y subcategoría válidas.");

      const [cat, sub] = await Promise.all([
        supabase.from("categorias_carpetas").select("categoria").eq("categoria", categoria).eq("activa", true).maybeSingle(),
        supabase.from("subcategorias_carpetas").select("subcategoria").eq("categoria", categoria).eq("subcategoria", subcategoria).eq("activa", true).maybeSingle(),
      ]);
      if (cat.error || sub.error) throw new Error("No se ha podido validar la categoría en Supabase. Inténtalo de nuevo.");
      if (!cat.data || !sub.data) throw new Error("La categoría o subcategoría ya no está activa en Supabase.");

      const { error } = await supabase.from("gastos").insert([{
        Fecha: fecha,
        Importe: esIngreso ? valor : -valor,
        Categoria: categoria,
        Subcategoria: subcategoria,
        Descripcion: descripcion.trim(),
        Usuario: usuario,
      }]);
      if (error) {
        console.error("Error al guardar gasto", error);
        throw new Error("No se ha podido guardar el movimiento.");
      }
      setImporte("");
      setDescripcion("");
      setMensaje("✅ Movimiento guardado en gastos.");
    } catch (error) {
      setErrorFormulario(error instanceof Error ? error.message : "Error inesperado al guardar.");
    } finally {
      bloqueoGuardado.current = false;
      setGuardando(false);
    }
  }

  // ============================================================
  // SECCIÓN 6. INTERFAZ MÓVIL COMPACTA
  // iPhone 15: controles legibles, rejilla de tres columnas.
  // ============================================================
  return (
    <div style={{ maxWidth: 600, margin: "auto", width: "100%" }}>
      <div style={{ background: "white", borderRadius: 18, padding: 12, boxShadow: "0 4px 10px rgba(0,0,0,.08)" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,2fr) minmax(0,1fr)", gap: 8 }}>
            <input aria-label="Fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} style={{ ...inputStyle, minWidth: 0 }} disabled={guardando} />
            <button type="button" aria-label={esIngreso ? "Ingreso" : "Gasto"} aria-pressed={esIngreso} onClick={() => setEsIngreso(!esIngreso)} disabled={guardando} style={{ ...buttonBase, background: esIngreso ? "#16a34a" : "#dc2626", color: "white", fontWeight: 700 }}>
              {esIngreso ? "💰 Ingreso" : "💸 Gasto"}
            </button>
          </div>
          <input aria-label="Importe" type="text" inputMode="decimal" enterKeyHint="done" placeholder="💶 Importe" value={importe} onChange={(e) => setImporte(e.target.value)} disabled={guardando} style={{ ...inputStyle, fontSize: 28, fontWeight: 700, textAlign: "center" }} />
          <div style={{ fontSize: 13, fontWeight: 700, color: "#334155" }}>Accesos directos</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 6 }}>
            {ACCESOS.map((acceso) => {
              const disponible = !cargando && categoriasBD.some((c) => c.categoria === acceso.categoria) && subcategoriasBD.some((s) => s.categoria === acceso.categoria && s.subcategoria === acceso.subcategoria);
              return (
                <button type="button" key={acceso.etiqueta} disabled={!disponible || guardando} onClick={() => aplicarAcceso(acceso)} title={disponible ? acceso.etiqueta : "No disponible en Supabase"} style={{ ...buttonBase, padding: "8px 2px", fontSize: 12, background: "#eaf2ff", color: "#1e3a8a", opacity: disponible ? 1 : 0.4, overflowWrap: "anywhere" }}>
                  <span aria-hidden="true">{acceso.icono}</span><br />{acceso.etiqueta}
                </button>
              );
            })}
          </div>
          <select aria-label="Categoría" value={categoria} onChange={(e) => cambiarCategoria(e.target.value)} disabled={cargando || guardando} style={inputStyle}>
            <option value="">Selecciona categoría</option>
            {categoriasBD.map((c) => <option key={c.categoria} value={c.categoria}>{c.categoria}</option>)}
          </select>
          <select aria-label="Subcategoría" value={subcategoria} onChange={(e) => { setSubcategoria(e.target.value); setErrorFormulario(""); }} disabled={!categoria || cargando || guardando} style={inputStyle}>
            <option value="">Selecciona subcategoría</option>
            {subcategoriasDisponibles.map((s) => <option key={`${s.categoria}-${s.subcategoria}`} value={s.subcategoria}>{s.subcategoria}</option>)}
          </select>
          <textarea aria-label="Descripción" rows={2} placeholder="📝 Descripción (opcional)" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} disabled={guardando} style={{ ...inputStyle, resize: "vertical" }} />
          {errorFormulario && <div role="alert" style={{ color: "#b91c1c", fontSize: 14 }}>{errorFormulario}</div>}
          {mensaje && <div role="status" style={{ color: "#166534", fontSize: 14 }}>{mensaje}</div>}
          <button type="button" onClick={() => void guardarGasto()} disabled={guardando || cargando || categoriasBD.length === 0} style={{ ...buttonBase, padding: 13, fontSize: 17, fontWeight: 700, background: "linear-gradient(135deg,#0ea5e9,#1d4ed8)", color: "white", opacity: guardando || cargando || categoriasBD.length === 0 ? .6 : 1 }}>
            {guardando ? "Guardando..." : "💾 GUARDAR GASTO"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// SECCIÓN 7. ESTILOS REUTILIZABLES
// ============================================================
const inputStyle = {
  width: "100%", boxSizing: "border-box", minHeight: 42,
  padding: "9px 10px", borderRadius: 10, border: "1px solid #dbe4ee",
  backgroundColor: "#f8fafc", color: "#111827", fontSize: 16,
} as const;
const buttonBase = {
  border: "none", borderRadius: 10, minHeight: 42, cursor: "pointer",
} as const;
