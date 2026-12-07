'use client';
// ============================================================
// SECCION 1. IMPORTACIONES DEL ADMINISTRADOR
// ============================================================
import { useEffect, useState } from 'react';
import AdminGastos from './AdminGastos';
import AdminImportar from './AdminImportar';
import AdminCategorias from './AdminCategorias';
import AdminEstadisticas from './AdminEstadisticas';
import AdminBaseDatos from './AdminBaseDatos';
import AdminCarpetas from './Carpetas/AdminCarpetas';
import AdminValidacion from './AdminValidacion';

export default function AdminPage() {
  // ============================================================
  // SECCION 2. ESTADO DEL ADMINISTRADOR
  // ============================================================
  const [pantalla,setPantalla] = useState('GASTOS');
  const [acceso,setAcceso] = useState<'comprobando'|'permitido'|'denegado'>('comprobando');
  // ============================================================
  // SECCION 3. COMPROBACION PROVISIONAL DE ACCESO (SIN CAMBIOS)
  // No sustituye autenticacion real ni RLS.
  // ============================================================
  useEffect(()=>{
    const autorizado=sessionStorage.getItem('anapurnis_admin_acceso')==='si' && localStorage.getItem('usuario')==='Administrador';
    setAcceso(autorizado?'permitido':'denegado');
  },[]);
  // ============================================================
  // SECCION 4. MENU UNIFICADO (NUEVA VALIDACION)
  // ============================================================
  const menu=[
    {nombre:'GASTOS',icono:'💰'},
    {nombre:'IMPORTAR',icono:'📥'},
    {nombre:'CATEGORIAS',icono:'🏷️'},
    {nombre:'ESTADISTICAS',icono:'📊'},
    {nombre:'BASE DATOS',icono:'🗄️'},
    {nombre:'CARPETAS',icono:'📁'},
    {nombre:'VALIDACION',icono:'✅'},
  ];
  // ============================================================
  // SECCION 5. PANTALLA SIN ACCESO
  // ============================================================
  if(acceso==='comprobando') return null;
  if(acceso==='denegado') return <div style={{maxWidth:420,margin:'80px auto',padding:24,textAlign:'center'}}>
    <h2>Acceso al administrador</h2><p>Introduce la contraseña desde el inicio de ANAPURNIS.</p>
    <button type="button" onClick={()=>{window.location.href='/';}} style={{padding:'12px 20px',background:'#2563eb',color:'white',border:0,borderRadius:10}}>Ir al inicio</button>
  </div>;
  // ============================================================
  // SECCION 6. PANEL Y CONTENIDO (NUEVA VALIDACION)
  // ============================================================
  return <div style={{display:'flex',minHeight:'100vh',background:'#f8fafc'}}>
    <aside style={{width:250,flexShrink:0,background:'#0f172a',color:'white',padding:20,boxShadow:'2px 0 10px rgba(0,0,0,.1)'}}>
      <h2 style={{marginBottom:25}}>⚙️ Anapurnis Admin</h2>
      {menu.map(item=><button key={item.nombre} type="button" onClick={()=>setPantalla(item.nombre)} style={{width:'100%',textAlign:'left',padding:14,marginBottom:8,border:0,borderRadius:10,cursor:'pointer',fontSize:15,background:pantalla===item.nombre?'#2563eb':'#1e293b',color:'white'}}>{item.icono} {item.nombre}</button>)}
    </aside>
    <div style={{flex:1,minWidth:0,padding:30}}>
      {pantalla==='GASTOS'&&<AdminGastos/>}
      {pantalla==='IMPORTAR'&&<AdminImportar/>}
      {pantalla==='CATEGORIAS'&&<AdminCategorias/>}
      {pantalla==='ESTADISTICAS'&&<AdminEstadisticas/>}
      {pantalla==='BASE DATOS'&&<AdminBaseDatos/>}
      {pantalla==='CARPETAS'&&<AdminCarpetas/>}
      {pantalla==='VALIDACION'&&<AdminValidacion/>}
    </div>
  </div>;
}
