import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from '../lib/api'
import type { User } from '../types'

type AuthValue = { user:User|null; loading:boolean; login:(email:string,password:string)=>Promise<void>; logout:()=>Promise<void>; can:(permission:string)=>boolean }
const AuthContext = createContext<AuthValue|null>(null)

export function AuthProvider({children}:{children:ReactNode}) {
  const [user,setUser] = useState<User|null>(null)
  const [loading,setLoading] = useState(true)
  useEffect(() => { api<User>('/auth/me').then(setUser).catch(()=>setUser(null)).finally(()=>setLoading(false)) }, [])
  async function login(email:string,password:string) { setUser(await api<User>('/auth/login',{method:'POST',body:JSON.stringify({email,password})})) }
  async function logout() { await api('/auth/logout',{method:'POST'}); setUser(null) }
  return <AuthContext.Provider value={{user,loading,login,logout,can:p=>!!user?.permissions.includes(p)}}>{children}</AuthContext.Provider>
}
export function useAuth(){ const value=useContext(AuthContext); if(!value) throw new Error('AuthProvider faltante'); return value }

