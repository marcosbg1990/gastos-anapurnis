'use client'

// ============================================================
// SECCIÓN 1. IMPORTACIONES
// ============================================================
import { useEffect, useState } from 'react'
import AdminGastos from './AdminGastos'
import AdminImportar from './AdminImportar'
import AdminExportar from './AdminExportar'
import AdminCategorias from './AdminCategorias'
import AdminEstadisticas from './AdminEstadisticas'
import AdminBaseDatos from './AdminBaseDatos'
import AdminCarpetas from './Carpetas/AdminCarpetas'

// ============================================================
// SECCIÓN 2. ESTADO DEL ADMINISTRADOR
// ============================================================
export default function AdminPage() {
  const [pantalla, setPantalla] = useState('GASTOS')
  const [acceso, setAcceso] = useState<'comprobando' | 'permitido' | 'denegado'>('comprobando')

  // ============================================================
  // SECCIÓN 3. COMPROBACIÓN PROVISIONAL DE ACCESO
  // Esta marca del navegador se puede falsificar. No sustituye
  // autenticación real ni políticas RLS en Supabase.
  // ============================================================
  useEffect(() => {
    const autorizado =
      sessionStorage.getItem('anapurnis_admin_acceso') === 'si' &&
      localStorage.getItem('usuario') === 'Administrador'
    setAcceso(autorizado ? 'permitido' : 'denegado')
  }, [])

  // ============================================================
  // SECCIÓN 4. MENÚ EXISTENTE
  // ============================================================
  const menu = [
    { nombre: 'GASTOS', icono: '💰' },
    { nombre: 'IMPORTAR', icono: '📥' },
    { nombre: 'EXPORTAR', icono: '📤' },
    { nombre: 'CATEGORIAS', icono: '🏷️' },
    { nombre: 'ESTADISTICAS', icono: '📊' },
    { nombre: 'BASE DATOS', icono: '🗄️' },
    { nombre: 'CARPETAS', icono: '📁' }
  ]

  // ============================================================
  // SECCIÓN 5. PANTALLA SIN ACCESO
  // ============================================================
  if (acceso === 'comprobando') return null
  if (acceso === 'denegado') {
    return (
      <div style={{ maxWidth: 420, margin: '80px auto', padding: 24, textAlign: 'center' }}>
        <h2>Acceso al administrador</h2>
        <p>Introduce la contraseña desde el inicio de ANAPURNIS.</p>
        <button type="button" onClick={() => { window.location.href = '/' }}
          style={{ padding: '12px 20px', background: '#2563eb', color: 'white', border: 'none', borderRadius: 10 }}>
          Ir al inicio
        </button>
      </div>
    )
  }

  // ============================================================
  // SECCIÓN 6. PANEL ADMINISTRADOR EXISTENTE
  // ============================================================
  return (
    <div style={{ display: 'flex', minHeight: '100vh', backgroundColor: '#f8fafc' }}>
      {/* MENÚ LATERAL */}
      <div style={{ width: '250px', backgroundColor: '#0f172a', color: 'white', padding: '20px', boxShadow: '2px 0px 10px rgba(0,0,0,0.1)' }}>
        <h2 style={{ marginBottom: '25px' }}>⚙️ Anapurnis Admin</h2>
        {menu.map((item) => (
          <button key={item.nombre} onClick={() => setPantalla(item.nombre)}
            style={{ width: '100%', textAlign: 'left', padding: '14px', marginBottom: '8px', border: 'none', borderRadius: '10px', cursor: 'pointer', fontSize: '15px', backgroundColor: pantalla === item.nombre ? '#2563eb' : '#1e293b', color: 'white' }}>
            {item.icono} {item.nombre}
          </button>
        ))}
      </div>
      {/* CONTENIDO */}
      <div style={{ flex: 1, padding: '30px' }}>
        {pantalla === 'GASTOS' && <AdminGastos />}
        {pantalla === 'IMPORTAR' && <AdminImportar />}
        {pantalla === 'EXPORTAR' && <AdminExportar />}
        {pantalla === 'CATEGORIAS' && <AdminCategorias />}
        {pantalla === 'ESTADISTICAS' && <AdminEstadisticas />}
        {pantalla === 'BASE DATOS' && <AdminBaseDatos />}
        {pantalla === 'CARPETAS' && <AdminCarpetas />}
      </div>
    </div>
  )
}
