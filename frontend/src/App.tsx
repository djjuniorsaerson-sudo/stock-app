import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './context/AuthContext'
import { Layout } from './components/Layout'
import { Login } from './pages/Login'
import { Dashboard } from './pages/Dashboard'
import { Stock } from './pages/Stock'
import { Operation } from './pages/Operation'
import { History } from './pages/History'
import { Products } from './pages/Products'
import { Users } from './pages/SimpleAdmin'
import { Settings } from './pages/Settings'
import { Shifts } from './pages/Shifts'
import { Recipes } from './pages/Recipes'
import { WeeklyControl } from './pages/WeeklyControl'

function Protected(){const {user,loading}=useAuth();if(loading)return <div className="grid min-h-screen place-items-center text-sm text-slate-500">Cargando StockApp…</div>;return user?<Layout/>:<Navigate to="/login" replace/>}
export default function App(){return <Routes><Route path="/login" element={<Login/>}/><Route element={<Protected/>}><Route index element={<Dashboard/>}/><Route path="stock" element={<Stock/>}/><Route path="entradas" element={<Operation type="entry"/>}/><Route path="turnos" element={<Shifts/>}/><Route path="control-semanal" element={<WeeklyControl/>}/><Route path="recetas" element={<Recipes/>}/><Route path="perdidas" element={<Operation type="loss"/>}/><Route path="historial" element={<History/>}/><Route path="productos" element={<Products/>}/><Route path="usuarios" element={<Users/>}/><Route path="configuracion" element={<Settings/>}/></Route><Route path="*" element={<Navigate to="/" replace/>}/></Routes>}

