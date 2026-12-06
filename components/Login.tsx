'use client'

// ============================================================
// SECCIÓN 1. IMPORTACIONES Y TIPOS
// ============================================================
import { useState } from 'react'

type Props = {
  onLogin: (usuario: string) => void
}

// ============================================================
// SECCIÓN 2. COMPONENTE Y ESTADOS
// ============================================================
export default function Login({ onLogin }: Props) {
  const [usuario, setUsuario] = useState('Ana')
  const [password, setPassword] = useState('')

  // ============================================================
  // SECCIÓN 3. VALIDACIÓN DE CONTRASEÑA EXISTENTE
  // Sustituye el texto marcador por la contraseña que YA tienes
  // en tu Login.tsx original. No inventes otra contraseña.
  // ============================================================
  function passwordCorrecta() {
    return password === 'PEGA_AQUI_TU_CONTRASENA_ACTUAL'
  }

  // ============================================================
  // SECCIÓN 4. ENTRADA NORMAL Y ENTRADA ADMINISTRADOR
  // ============================================================
  function entrar() {
    if (!passwordCorrecta()) {
      alert('Contraseña incorrecta')
      return
    }

    if (usuario === 'Administrador') {
      entrarAdministrador()
      return
    }

    sessionStorage.removeItem('anapurnis_admin_acceso')
    localStorage.setItem('usuario', usuario)
    onLogin(usuario)
  }

  function entrarAdministrador() {
    if (!passwordCorrecta()) {
      alert('Contraseña incorrecta')
      return
    }
    // Marca temporal de navegación, NO autorización segura.
    sessionStorage.setItem('anapurnis_admin_acceso', 'si')
    localStorage.setItem('usuario', 'Administrador')
    window.location.href = '/admin'
  }

  // ============================================================
  // SECCIÓN 5. INTERFAZ DEL LOGIN
  // ============================================================
  return (
    <div style={{ maxWidth: '400px', margin: '50px auto' }}>
      <div style={{ background: 'white', padding: '20px', borderRadius: '20px' }}>
        <h2>💰 Gastos Familiares</h2>
        <select
          value={usuario}
          onChange={(e) => setUsuario(e.target.value)}
          style={inputStyle}
        >
          <option>Ana</option>
          <option>Marcos</option>
          <option>Administrador</option>
        </select>
        <input
          type="password"
          placeholder="Contraseña"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') entrar() }}
          style={inputStyle}
        />
        <button type="button" onClick={entrar} style={botonStyle}>
          Entrar
        </button>
        {usuario === 'Administrador' && (
          <button
            type="button"
            onClick={entrarAdministrador}
            style={{ ...botonStyle, marginTop: '10px', background: '#475569' }}
          >
            ⚙️ ACCESO ADMIN
          </button>
        )}
      </div>
    </div>
  )
}

// ============================================================
// SECCIÓN 6. ESTILOS
// ============================================================
const inputStyle = {
  width: '100%',
  padding: '12px',
  marginBottom: '10px',
  borderRadius: '10px',
  border: '1px solid #dbe4ee'
} as const

const botonStyle = {
  width: '100%',
  padding: '12px',
  border: 'none',
  borderRadius: '10px',
  background: '#2563eb',
  color: 'white',
  fontWeight: 'bold'
} as const
