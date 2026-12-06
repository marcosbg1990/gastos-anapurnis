"use client";

// ============================================================
// SECCIÓN 1. IMPORTACIONES
// ============================================================
import { useEffect, useState } from "react";
import Header from "../components/Header";
import DashboardMensual from "../components/DashboardMensual";
import DashboardAnual from "../components/DashboardAnual";
import IntroducirGasto from "../components/IntroducirGasto";
import DashboardMovimientos from "../components/DashboardMovimientos";
import Login from "../components/Login";

export default function Home() {
  // ============================================================
  // SECCIÓN 2. ESTADO DE NAVEGACIÓN Y USUARIO
  // ============================================================
  const [pantalla, setPantalla] = useState("RESUMEN MENSUAL");
  const [usuario, setUsuario] = useState("");
  const [cargado, setCargado] = useState(false);

  // ============================================================
  // SECCIÓN 3. RECUPERACIÓN DE LA SESIÓN EXISTENTE
  // No modifica el mecanismo de Login actual.
  // ============================================================
  useEffect(() => {
    const usuarioGuardado = localStorage.getItem("usuario");
    if (usuarioGuardado) setUsuario(usuarioGuardado);
    setCargado(true);
  }, []);

  // ============================================================
  // SECCIÓN 4. ACCESO Y PANTALLAS
  // ============================================================
  if (!cargado) return null;
  if (!usuario) return <Login onLogin={setUsuario} />;

  return (
    <div style={{ backgroundColor: "#f5f7fa", minHeight: "100vh", padding: "12px" }}>
      <Header pantalla={pantalla} setPantalla={setPantalla} usuario={usuario} />
      {pantalla === "INFO MENSUAL" && <DashboardMensual />}
      {pantalla === "INFO ANUAL" && <DashboardAnual />}
      {pantalla === "NUEVO GASTO" && <IntroducirGasto usuario={usuario} />}
      {pantalla === "MOVIMIENTOS" && <DashboardMovimientos />}
    </div>
  );
}
