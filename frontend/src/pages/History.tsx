import { useEffect, useMemo, useState } from 'react'
import { Camera, ChevronLeft, ChevronRight, Download, LoaderCircle, Search, X } from 'lucide-react'
import { Empty } from '../components/Empty'
import { api, formatDate, formatQty } from '../lib/api'
import type { Movement, Product } from '../types'

const movementLabels: Record<string, string> = { INITIAL:'Stock inicial', ENTRY:'Entrada', LOSS:'Pérdida', ADJUSTMENT:'Ajuste', REVERSAL:'Reversión', SHIFT_DISPATCH:'Envío a producción', SHIFT_RETURN:'Devolución de producción', RECIPE_CONSUMPTION:'Ingrediente utilizado', RECIPE_PRODUCTION:'Producción de receta', WEEKLY_USAGE:'Consumo semanal' }
const movementTone = (type: string) => type === 'ENTRY' || type === 'SHIFT_RETURN' || type === 'RECIPE_PRODUCTION' ? 'text-emerald-700' : type === 'LOSS' ? 'text-red-700' : type === 'SHIFT_DISPATCH' || type === 'RECIPE_CONSUMPTION' || type === 'WEEKLY_USAGE' ? 'text-blue-700' : 'text-slate-700'

export function History() {
  const [moves, setMoves] = useState<Movement[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [product, setProduct] = useState('')
  const [type, setType] = useState('')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState(1)
  const perPage = 15

  useEffect(() => {
    Promise.all([
      api<Movement[]>('/movements?page_size=200'),
      api<Product[]>('/products'),
    ]).then(([movementRows, productRows]) => {
      setMoves(movementRows)
      setProducts(productRows)
    }).finally(() => setLoading(false))
  }, [])
  const names = useMemo(() => Object.fromEntries(products.map((item) => [item.id, item.name])), [products])
  const visible = useMemo(() => moves.filter((move) => (!product || move.product_id === product)
    && (!type || move.movement_type === type)
    && (!search || `${names[move.product_id] ?? ''} ${move.reference ?? ''} ${move.reason ?? ''}`.toLowerCase().includes(search.toLowerCase()))), [moves, product, type, search, names])
  const pages = Math.max(1, Math.ceil(visible.length / perPage))
  const currentPage = Math.min(page, pages)
  const displayed = visible.slice((currentPage - 1) * perPage, currentPage * perPage)
  const filtersActive = Boolean(product || type || search)

  useEffect(() => { setPage(1) }, [product, type, search])

  return <div className="space-y-5">
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="text-sm text-slate-500">{loading ? 'Cargando movimientos…' : `${visible.length} movimientos · libro auditable`}</p><h2 className="mt-1 text-2xl font-bold">Historial</h2></div><div className="flex gap-2"><a className="btn-secondary flex-1" href="/api/exports/movements.csv"><Download size={16}/>CSV</a><a className="btn-secondary flex-1" href="/api/exports/movements.xlsx"><Download size={16}/>XLSX</a></div></div>
    <div className="panel p-3"><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_240px_190px]"><label className="relative sm:col-span-2 lg:col-span-1"><span className="sr-only">Buscar movimientos</span><Search className="absolute left-3 top-3 text-slate-400" size={18}/><input className="field pl-10" placeholder="Buscar producto, motivo o referencia" value={search} onChange={(event) => setSearch(event.target.value)}/></label><select aria-label="Filtrar por producto" className="field" value={product} onChange={(event) => setProduct(event.target.value)}><option value="">Todos los productos</option>{products.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select><select aria-label="Filtrar por tipo" className="field" value={type} onChange={(event) => setType(event.target.value)}><option value="">Todos los tipos</option>{Object.entries(movementLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>{filtersActive && <button type="button" className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:underline" onClick={() => { setProduct(''); setType(''); setSearch('') }}><X size={14}/>Limpiar filtros</button>}</div>
    {loading ? <div className="panel flex min-h-48 items-center justify-center gap-2 text-sm font-medium text-slate-500"><LoaderCircle className="animate-spin" size={19}/>Cargando historial…</div> : visible.length ? <>
      <div className="hidden table-wrap lg:block"><table className="data-table"><thead><tr><th>Fecha y hora</th><th>Producto</th><th>Tipo</th><th>Presentación</th><th className="text-right">Cant. base</th><th className="text-right">Anterior</th><th className="text-right">Posterior</th><th>Motivo / referencia</th><th>Foto</th></tr></thead><tbody>{displayed.map((move) => <tr key={move.id}><td className="whitespace-nowrap text-slate-500">{formatDate(move.occurred_at)}</td><td className="font-semibold">{names[move.product_id] ?? 'Producto'}</td><td><span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold">{movementLabels[move.movement_type] ?? move.movement_type}</span></td><td>{move.presentation_name ?? '—'} <span className="text-xs text-slate-400">× {formatQty(move.factor_used)}</span></td><td className={`text-right font-bold ${movementTone(move.movement_type)}`}>{Number(move.base_quantity) >= 0 ? '+' : ''}{formatQty(move.base_quantity)}</td><td className="text-right tabular-nums">{formatQty(move.stock_before)}</td><td className="text-right tabular-nums">{formatQty(move.stock_after)}</td><td className="max-w-[220px] truncate text-slate-600">{move.reason || move.reference || '—'}</td><td>{move.has_photo ? <a className="inline-flex items-center gap-1 text-sm font-semibold text-blue-700 hover:underline" href={`/api/movements/${move.id}/photo`} target="_blank" rel="noreferrer"><Camera size={16}/>Ver</a> : '—'}</td></tr>)}</tbody></table></div>
      <div className="space-y-3 lg:hidden">{displayed.map((move) => <article key={move.id} className="panel p-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-bold">{names[move.product_id] ?? 'Producto'}</p><p className="mt-0.5 text-xs text-slate-500">{formatDate(move.occurred_at)}</p></div><p className={`whitespace-nowrap text-lg font-bold tabular-nums ${movementTone(move.movement_type)}`}>{Number(move.base_quantity) >= 0 ? '+' : ''}{formatQty(move.base_quantity)}</p></div><div className="mt-3 flex flex-wrap items-center gap-2"><span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold">{movementLabels[move.movement_type] ?? move.movement_type}</span><span className="text-xs text-slate-500">Stock {formatQty(move.stock_before)} → <strong className="text-slate-700">{formatQty(move.stock_after)}</strong></span></div>{(move.reason || move.reference) && <p className="mt-3 text-sm text-slate-600">{move.reason || move.reference}</p>}{move.has_photo && <a className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700" href={`/api/movements/${move.id}/photo`} target="_blank" rel="noreferrer"><Camera size={16}/>Ver foto adjunta</a>}</article>)}</div>
      {pages > 1 && <nav aria-label="Páginas del historial" className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4"><p className="text-sm text-slate-500">Mostrando {(currentPage - 1) * perPage + 1}–{Math.min(currentPage * perPage, visible.length)} de {visible.length}</p><div className="flex items-center gap-2"><button type="button" className="btn-secondary px-3" disabled={currentPage === 1} onClick={() => setPage((value) => Math.max(1, value - 1))}><ChevronLeft size={17}/>Anterior</button><span className="text-sm font-semibold">Página {currentPage} de {pages}</span><button type="button" className="btn-secondary px-3" disabled={currentPage === pages} onClick={() => setPage((value) => Math.min(pages, value + 1))}>Siguiente<ChevronRight size={17}/></button></div></nav>}
    </> : <div className="panel"><Empty title="Sin movimientos" description="No hay resultados para los filtros seleccionados."/></div>}
  </div>
}
