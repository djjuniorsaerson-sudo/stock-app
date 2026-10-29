import { useEffect, useMemo, useState, type ComponentType } from 'react'
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  Boxes,
  CheckCircle2,
  Clock3,
  PackageCheck,
  TriangleAlert,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { Empty } from '../components/Empty'
import { Status } from '../components/Status'
import { useAuth } from '../context/AuthContext'
import { api, formatDate, formatQty } from '../lib/api'
import type { Movement, StockRow } from '../types'

type ActionTone = 'green' | 'red' | 'blue'

type QuickActionProps = {
  to: string
  title: string
  description: string
  result: string
  button: string
  tone: ActionTone
  Icon: ComponentType<{ size?: number; strokeWidth?: number }>
}

const tones: Record<ActionTone, { border: string; icon: string; button: string }> = {
  green: {
    border: 'border-emerald-200',
    icon: 'bg-emerald-50 text-emerald-700',
    button: 'border-emerald-700 bg-emerald-700 hover:bg-emerald-800',
  },
  red: {
    border: 'border-red-200',
    icon: 'bg-red-50 text-red-700',
    button: 'border-red-700 bg-red-700 hover:bg-red-800',
  },
  blue: {
    border: 'border-blue-200',
    icon: 'bg-blue-50 text-blue-700',
    button: 'border-blue-700 bg-blue-700 hover:bg-blue-800',
  },
}

function QuickAction({ to, title, description, result, button, tone, Icon }: QuickActionProps) {
  const colors = tones[tone]
  return (
    <article className={`flex flex-col rounded-xl border bg-white p-4 shadow-quiet sm:p-5 ${colors.border}`}>
      <div className={`grid size-11 place-items-center rounded-lg ${colors.icon}`}>
        <Icon size={22} strokeWidth={2} />
      </div>
      <h3 className="mt-3 text-lg font-bold text-slate-900 sm:mt-4">{title}</h3>
      <p className="mt-1 text-sm leading-6 text-slate-600 sm:min-h-12">{description}</p>
      <p className="mt-3 text-xs font-bold uppercase tracking-wide text-slate-500">Resultado: <span className="normal-case tracking-normal text-slate-800">{result}</span></p>
      <Link to={to} className={`btn mt-4 w-full text-white sm:mt-5 ${colors.button}`}>
        {button}<ArrowRight size={17} />
      </Link>
    </article>
  )
}

function greeting() {
  const hour = new Date().getHours()
  if (hour < 12) return 'Buen día'
  if (hour < 20) return 'Buenas tardes'
  return 'Buenas noches'
}

export function Dashboard() {
  const [stock, setStock] = useState<StockRow[]>([])
  const [moves, setMoves] = useState<Movement[]>([])
  const [loading, setLoading] = useState(true)
  const { can, user } = useAuth()
  const canViewStock = can('stock.view')
  const canViewMovements = can('movements.view')

  useEffect(() => {
    Promise.all([
      canViewStock ? api<StockRow[]>('/stock?page_size=100') : Promise.resolve([]),
      canViewMovements ? api<Movement[]>('/movements?page_size=6') : Promise.resolve([]),
    ]).then(([stockRows, movementRows]) => {
      setStock(stockRows)
      setMoves(movementRows)
    }).finally(() => setLoading(false))
  }, [])

  const low = stock.filter((item) => item.status !== 'Normal')
  const withoutStock = stock.filter((item) => item.status === 'Sin stock').length
  const firstName = user?.full_name.trim().split(/\s+/)[0] || ''
  const stockByProduct = useMemo(
    () => Object.fromEntries(stock.map((item) => [item.product_id, item])),
    [stock],
  )

  function movementText(movement: Movement) {
    const item = stockByProduct[movement.product_id]
    const product = item?.product ?? 'Producto'
    const unit = item?.unit ?? ''
    const quantity = `${formatQty(Math.abs(Number(movement.base_quantity)))}${unit ? ` ${unit}` : ''}`
    if (movement.movement_type === 'ENTRY') return `Entraron ${quantity} de ${product}`
    if (movement.movement_type === 'LOSS') return `Se descontaron ${quantity} de ${product}`
    if (movement.movement_type === 'SHIFT_DISPATCH') return `Se enviaron ${quantity} de ${product} a producción`
    if (movement.movement_type === 'SHIFT_RETURN') return `Volvieron ${quantity} de ${product} al stock`
    if (movement.movement_type === 'ADJUSTMENT') return `Se corrigió el stock de ${product}`
    if (movement.movement_type === 'REVERSAL') return `Se anuló una operación de ${product}`
    return `Se actualizó el stock de ${product}`
  }

  return (
    <div className="space-y-6">
      <section>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium text-brand-700">{greeting()}{firstName ? `, ${firstName}` : ''}</p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Elegí qué pasó</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Tocá una opción. Antes de guardar, vas a poder revisar las cantidades y cómo quedará el stock.</p>
          </div>
          {can('stock.view') && <Link to="/stock" className="btn-secondary shrink-0"><Boxes size={17}/>Consultar stock</Link>}
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {can('entries.create') && (
            <QuickAction to="/entradas" title="Ingreso" description="Usá esta opción cuando recibís cajones, bolsas, packs o unidades." result="el stock aumenta" button="Registrar ingreso" tone="green" Icon={ArrowDownToLine}/>
          )}
          {can('shifts.create') && (
            <QuickAction to="/turnos" title="Producción" description="Elegí los productos que salen del depósito para cocinar o preparar." result="sale del stock y queda en cocina" button="Enviar a producción" tone="blue" Icon={Clock3}/>
          )}
          {can('losses.create') && (
            <QuickAction to="/perdidas" title="Descarte" description="Usá esta opción si algo se rompió, venció, secó o quedó en mal estado." result="el stock disminuye" button="Registrar descarte" tone="red" Icon={ArrowUpFromLine}/>
          )}
        </div>
      </section>

      {can('stock.view') && (
        <section aria-label="Resumen del stock" className="border-y border-slate-200 bg-white px-4 py-4 sm:px-5">
          <div className="grid grid-cols-3 divide-x divide-slate-200">
            <Link to="/stock" className="group pr-3"><p className="text-xs font-medium text-slate-500">Productos cargados</p><p className="mt-1 text-xl font-bold tabular-nums group-hover:text-brand-700">{loading ? '—' : stock.length}</p></Link>
            <Link to="/stock" className="group px-3 sm:px-6"><p className="text-xs font-medium text-slate-500">Hay que reponer</p><p className="mt-1 text-xl font-bold tabular-nums text-amber-700">{loading ? '—' : low.length}</p></Link>
            <Link to="/stock" className="group pl-3 sm:pl-6"><p className="text-xs font-medium text-slate-500">Agotados</p><p className="mt-1 text-xl font-bold tabular-nums text-red-700">{loading ? '—' : withoutStock}</p></Link>
          </div>
        </section>
      )}

      <section className="grid items-start gap-5 xl:grid-cols-[.9fr_1.25fr]">
        {can('stock.view') && (
          <div className="panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="flex items-start gap-3"><TriangleAlert className="mt-0.5 text-amber-600" size={19}/><div><h3 className="font-bold">Hay que reponer</h3><p className="text-xs text-slate-500">Productos que quedan pocos o se terminaron</p></div></div>
              <Link to="/stock" className="text-sm font-semibold text-brand-700">Ver stock</Link>
            </div>
            {loading ? <p className="px-5 py-8 text-center text-sm text-slate-500">Revisando el stock…</p> : low.length ? (
              <div className="divide-y divide-slate-100">{low.slice(0, 5).map((item) => <div key={item.product_id} className="flex items-center gap-3 px-5 py-3"><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{item.product}</p><p className="text-xs text-slate-500">Quedan {formatQty(item.quantity)} {item.unit}</p></div><Status value={item.status}/></div>)}</div>
            ) : (
              <div className="flex items-center gap-3 px-5 py-6"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700"><CheckCircle2 size={19}/></span><div><p className="text-sm font-semibold">El stock está en orden</p><p className="text-xs text-slate-500">No hay productos que necesiten atención.</p></div></div>
            )}
          </div>
        )}

        {can('movements.view') && (
          <div className="panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="flex items-start gap-3"><PackageCheck className="mt-0.5 text-brand-700" size={19}/><div><h3 className="font-bold">Lo último que pasó</h3><p className="text-xs text-slate-500">Entradas, envíos y pérdidas recientes</p></div></div>
              <Link to="/historial" className="text-sm font-semibold text-brand-700">Ver todo</Link>
            </div>
            {loading ? <p className="px-5 py-8 text-center text-sm text-slate-500">Cargando los últimos cambios…</p> : moves.length ? (
              <div className="divide-y divide-slate-100">{moves.slice(0, 5).map((movement) => <div key={movement.id} className="flex items-start gap-3 px-5 py-3"><span className={`mt-1 size-2 shrink-0 rounded-full ${Number(movement.base_quantity) >= 0 ? 'bg-emerald-500' : 'bg-red-500'}`}/><div className="min-w-0 flex-1"><p className="text-sm font-semibold leading-5">{movementText(movement)}</p>{(movement.reason || movement.reference) && <p className="mt-0.5 truncate text-xs text-slate-500">{movement.reason || movement.reference}</p>}</div><time className="hidden whitespace-nowrap text-xs text-slate-500 sm:block">{formatDate(movement.occurred_at)}</time></div>)}</div>
            ) : <Empty title="Todavía no hay cambios" description="Las entradas y pérdidas aparecerán acá."/>}
          </div>
        )}
      </section>
    </div>
  )
}
