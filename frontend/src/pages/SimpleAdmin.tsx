import { useEffect, useState } from 'react'
import { api, formatDate } from '../lib/api'
import type { User } from '../types'
import { Empty } from '../components/Empty'
export function Users(){const [users,setUsers]=useState<User[]>([]);useEffect(()=>{api<User[]>('/users').then(setUsers).catch(()=>setUsers([]))},[]);return <div className="space-y-5"><div><p className="text-sm text-slate-500">Accesos y responsabilidades</p><h2 className="mt-1 text-2xl font-bold">Usuarios</h2></div><div className="table-wrap">{users.length?<table className="data-table"><thead><tr><th>Nombre</th><th>Correo</th><th>Estado</th><th>Último acceso</th><th>Permisos efectivos</th></tr></thead><tbody>{users.map(u=><tr key={u.id}><td className="font-semibold">{u.full_name}</td><td>{u.email}</td><td>{u.active?'Activo':'Inactivo'}</td><td>{formatDate(u.last_login_at)}</td><td>{u.permissions.length}</td></tr>)}</tbody></table>:<Empty title="Sin acceso a usuarios" description="Esta sección requiere el permiso users.manage."/>}</div></div>}

