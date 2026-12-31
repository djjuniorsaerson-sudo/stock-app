import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { Archive, BookOpen, Boxes, CalendarDays, ChevronDown, ClipboardCheck, History, LayoutDashboard, LogOut, Menu, Moon, MoreHorizontal, PackagePlus, Settings, ShieldCheck, Sun, TimerReset, TriangleAlert, Users, X } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useTheme } from '../context/ThemeContext'
import { api } from '../lib/api'
import type { StorageLocation } from '../types'

const principal = [
  ['/','Inicio',LayoutDashboard,null], ['/stock','Stock actual',Boxes,'stock.view'], ['/entradas','Entrada de mercadería',PackagePlus,'entries.create'],
  ['/turnos','Producción',TimerReset,'shifts.view'], ['/control-semanal','Control semanal',CalendarDays,'shifts.close'], ['/recetas','Recetario',BookOpen,'stock.view'], ['/perdidas','Egreso por pérdida',TriangleAlert,'losses.create'], ['/historial','Historial',History,'movements.view']
] as const
const admin = [['/productos','Productos',Archive,'products.create'],['/usuarios','Usuarios',Users,'users.manage'],['/configuracion','Configuración',Settings,'units.manage']] as const

export function Layout(){
  const [open,setOpen]=useState(false); const [locations,setLocations]=useState<StorageLocation[]>([]); const [selectedLocation,setSelectedLocation]=useState(()=>localStorage.getItem('stockapp-location-id') || ''); const {user,logout,can}=useAuth(); const {theme,toggleTheme}=useTheme(); const location=useLocation()
  useEffect(() => { api<StorageLocation[]>('/locations').then((items) => { setLocations(items); const saved = localStorage.getItem('stockapp-location-id'); const valid = items.some((item) => item.id === saved); const next = valid ? saved! : items[0]?.id || ''; if (next) { localStorage.setItem('stockapp-location-id', next); setSelectedLocation(next) } }).catch(() => setLocations([])) }, [])
  function changeLocation(value:string) { localStorage.setItem('stockapp-location-id', value); setSelectedLocation(value); window.location.reload() }
  const title=[...principal,...admin].find(i=>i[0]===location.pathname)?.[1] ?? 'StockApp'
  const links=(items:typeof principal|typeof admin)=>items.filter(([, , ,permission])=>!permission||can(permission)).map(([to,label,Icon])=><NavLink key={to} to={to} onClick={()=>setOpen(false)} className={({isActive})=>`flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium ${isActive?'bg-brand-50 text-brand-800':'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}><Icon size={19}/>{label}</NavLink>)
  return <div data-app-shell data-theme={theme} className={`min-h-screen ${theme === 'dark' ? 'bg-[#0e1513]' : 'bg-[#f3f5f4]'}`}>
    {open&&<button aria-label="Cerrar menú" className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden" onClick={()=>setOpen(false)}/>} 
    <aside className={`fixed inset-y-0 left-0 z-40 flex w-[278px] flex-col overflow-y-auto border-r border-slate-200 bg-white p-4 transition-transform lg:w-[248px] lg:translate-x-0 ${open?'translate-x-0':'-translate-x-full'}`}>
      <div className="mb-7 flex h-11 items-center justify-between px-2"><div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-lg bg-brand-800 text-white"><ClipboardCheck size={20}/></span><div><strong className="block leading-tight">StockApp</strong><span className="text-xs text-slate-500">Control de inventario</span></div></div><button className="p-2 lg:hidden" onClick={()=>setOpen(false)}><X size={20}/></button></div>
      <nav className="space-y-1">{links(principal)}<p className="px-3 pb-2 pt-6 text-xs font-medium text-slate-500">Administración</p>{links(admin)}</nav>
      <div className="mt-auto border-t border-slate-200 pt-4"><button type="button" onClick={toggleTheme} className="mb-3 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100" aria-label={theme==='dark'?'Activar modo claro':'Activar modo oscuro'}>{theme==='dark'?<Sun size={18}/>:<Moon size={18}/>} {theme==='dark'?'Modo claro':'Modo oscuro'}</button><div className="mb-3 flex items-center gap-3 px-2"><span className="grid size-9 place-items-center rounded-full bg-slate-100 text-xs font-bold text-slate-600">{user?.full_name.split(' ').map(x=>x[0]).slice(0,2).join('')}</span><div className="min-w-0"><p className="truncate text-sm font-semibold">{user?.full_name}</p><p className="truncate text-xs text-slate-500">{user?.email}</p></div></div><button onClick={logout} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"><LogOut size={18}/>Cerrar sesión</button></div>
    </aside>
    <div className="min-w-0 lg:ml-[248px]"><header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur lg:px-8"><button className="-ml-2 p-2 lg:hidden" aria-label="Abrir menú" onClick={()=>setOpen(true)}><Menu size={22}/></button><h1 className="truncate text-lg font-bold text-slate-900">{title}</h1><div className="ml-auto flex items-center gap-2"><label className="sr-only" htmlFor="location-selector">Ubicación activa</label><select id="location-selector" aria-label="Ubicación activa" className="field h-10 min-w-36 bg-white py-1 text-sm" value={selectedLocation} onChange={(event)=>changeLocation(event.target.value)} disabled={!locations.length}>{locations.map((item)=><option key={item.id} value={item.id}>{item.name}</option>)}</select><div className="hidden items-center gap-2 text-sm text-slate-500 sm:flex"><ShieldCheck size={17} className="text-brand-700"/>Sesión segura<ChevronDown size={15}/></div><button type="button" onClick={toggleTheme} className="grid size-10 place-items-center rounded-lg text-slate-500 hover:bg-slate-100" aria-label={theme==='dark'?'Activar modo claro':'Activar modo oscuro'} title={theme==='dark'?'Modo claro':'Modo oscuro'}>{theme==='dark'?<Sun size={19}/>:<Moon size={19}/>}</button></div></header><main className="mx-auto max-w-[1500px] p-4 pb-24 md:p-6 md:pb-24 lg:p-8"><Outlet/></main></div>
    {!open&&<nav aria-label="Navegación rápida" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white/95 px-2 pt-2 shadow-[0_-4px_18px_rgba(15,23,42,.08)] backdrop-blur lg:hidden" style={{paddingBottom:'max(.5rem, env(safe-area-inset-bottom))'}}>
      <NavLink to="/" end className={({isActive})=>`mobile-nav ${isActive?'text-brand-800':'text-slate-500'}`}><LayoutDashboard size={20}/><span>Inicio</span></NavLink>
      <NavLink to="/stock" className={({isActive})=>`mobile-nav ${isActive?'text-brand-800':'text-slate-500'}`}><Boxes size={20}/><span>Stock</span></NavLink>
      {can('entries.create')?<NavLink to="/entradas" className={({isActive})=>`mobile-nav ${isActive?'text-emerald-700':'text-slate-500'}`}><PackagePlus size={20}/><span>Entrada</span></NavLink>:<span/>}
      {can('losses.create')?<NavLink to="/perdidas" className={({isActive})=>`mobile-nav ${isActive?'text-red-700':'text-slate-500'}`}><TriangleAlert size={20}/><span>Pérdida</span></NavLink>:<span/>}
      <button type="button" className="mobile-nav text-slate-500" onClick={()=>setOpen(true)}><MoreHorizontal size={21}/><span>Más</span></button>
    </nav>}
  </div>
}

