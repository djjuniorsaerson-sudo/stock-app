import { useEffect, useMemo, useState } from 'react'
import { ClipboardCheck, Download, LoaderCircle, Search, SlidersHorizontal, X } from 'lucide-react'
import { Empty } from '../components/Empty'
import { Status } from '../components/Status'
import { api, formatDate, formatQty, idempotencyKey } from '../lib/api'
import type { Category, StockRow } from '../types'

export function Stock() {
  const [rows, setRows] = useState<StockRow[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [state, setState] = useState('')
  const [sort, setSort] = useState<'product' | 'quantity'>('product')
  const [counting, setCounting] = useState<StockRow | null>(null)
  const [counted, setCounted] = useState('')
  const [observation, setObservation] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [countError, setCountError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.all([
      api<StockRow[]>('/stock?page_size=200'),
      api<Category[]>('/categories'),
    ]).then(([stockRows, categoryRows]) => {
      setRows(stockRows)
      setCategories(categoryRows)
    }).finally(() => setLoading(false))
  }, [])

  const visible = useMemo(() => rows
    .filter((item) => (!search || `${item.product} ${item.code}`.toLowerCase().includes(search.toLowerCase()))
      && (!category || item.category === category)
      && (!state || item.status === state))
    .sort((a, b) => sort === 'quantity'
      ? Number(a.quantity) - Number(b.quantity)
      : a.product.localeCompare(b.product)), [rows, search, category, state, sort])

  const filtersActive = Boolean(search || category || state || sort !== 'product')
  const clearFilters = () => { setSearch(''); setCategory(''); setState(''); setSort('product') }
  const openCount = (item: StockRow) => {
    setCounting(item); setCounted(String(Number(item.quantity))); setObservation(''); setConfirm(false); setCountError('')
  }

  return <div className="space-y-5">
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
      <div><p className="text-sm text-slate-500">{loading ? 'Cargando productos…' : `${visible.length} de ${rows.length} productos`}</p><h2 className="mt-1 text-2xl font-bold">Stock disponible</h2></div>
      <a className="btn-secondary" href="/api/exports/movements.xlsx"><Download size={17}/>Exportar movimientos</a>
    </div>

    <div className="panel p-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(220px,1fr)_200px_160px_160px]">
        <label className="relative"><span className="sr-only">Buscar</span><Search className="absolute left-3 top-3 text-slate-400" size={18}/><input className="field pl-10" placeholder="Buscar producto o código" value={search} onChange={(event) => setSearch(event.target.value)}/></label>
        <select className="field" aria-label="Categoría" value={category} onChange={(event) => setCategory(event.target.value)}><option value="">Todas las categorías</option>{categories.filter((item) => item.active).map((item) => <option key={item.id}>{item.name}</option>)}</select>
        <select className="field" aria-label="Estado" value={state} onChange={(event) => setState(event.target.value)}><option value="">Todos los estados</option><option>Normal</option><option>Stock bajo</option><option>Sin stock</option></select>
        <select className="field" aria-label="Orden" value={sort} onChange={(event) => setSort(event.target.value as 'product' | 'quantity')}><option value="product">Ordenar: nombre</option><option value="quantity">Menor stock primero</option></select>
      </div>
      {filtersActive && <button type="button" className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:underline" onClick={clearFilters}><X size={14}/>Limpiar filtros</button>}
    </div>

    {loading ? <div className="panel flex min-h-48 items-center justify-center gap-2 text-sm font-medium text-slate-500"><LoaderCircle className="animate-spin" size={19}/>Cargando stock…</div> : visible.length ? <>
      <div className="hidden table-wrap lg:block"><table className="data-table"><thead><tr><th>Código</th><th>Producto</th><th>Categoría</th><th className="text-right">Stock actual</th><th className="text-right">Mínimo</th><th>Estado</th><th>Último movimiento</th><th><span className="sr-only">Acciones</span></th></tr></thead><tbody>{visible.map((item) => <tr key={item.product_id} className="hover:bg-slate-50"><td className="font-mono text-xs text-slate-500">{item.code}</td><td className="font-semibold">{item.product}</td><td className="text-slate-600">{item.category ?? '—'}</td><td className="text-right font-bold tabular-nums">{formatQty(item.quantity)} <span className="font-normal text-slate-500">{item.unit}</span></td><td className="text-right text-slate-600">{item.minimum_stock ? formatQty(item.minimum_stock) : '—'}</td><td><Status value={item.status}/></td><td className="whitespace-nowrap text-slate-500">{formatDate(item.last_movement_at)}</td><td><button className="btn-secondary min-h-8 px-3 py-1" onClick={() => openCount(item)}><ClipboardCheck size={15}/>Conteo</button></td></tr>)}</tbody></table></div>
      <div className="space-y-3 lg:hidden">{visible.map((item) => <article key={item.product_id} className="panel overflow-hidden"><div className="flex items-start gap-3 p-4"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="font-bold">{item.product}</h3><Status value={item.status}/></div><p className="mt-1 text-xs text-slate-500">{item.code}{item.category ? ` · ${item.category}` : ''}</p></div><div className="text-right"><p className="text-xl font-bold tabular-nums">{formatQty(item.quantity)}</p><p className="text-xs text-slate-500">{item.unit}</p></div></div><div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-4 py-3"><div><p className="text-[11px] uppercase tracking-wide text-slate-400">Último movimiento</p><p className="mt-0.5 text-xs text-slate-600">{formatDate(item.last_movement_at)}</p></div><button className="btn-secondary min-h-9 px-3 py-1" onClick={() => openCount(item)}><ClipboardCheck size={15}/>Contar</button></div></article>)}</div>
    </> : <div className="panel"><Empty title="No encontramos productos" description="Probá modificando los filtros de búsqueda."/></div>}

    <p className="flex items-center gap-2 text-xs text-slate-500"><SlidersHorizontal size={14}/>Los filtros se aplican sobre los productos cargados.</p>

    {counting && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4"><div role="dialog" aria-modal="true" aria-labelledby="count-title" className="panel w-full max-w-md p-5 sm:p-6"><div className="mb-5 flex items-start justify-between"><div><h3 id="count-title" className="text-lg font-bold">Conteo físico</h3><p className="text-sm text-slate-500">{counting.product} · esperado {formatQty(counting.quantity)} {counting.unit}</p></div><button aria-label="Cerrar" onClick={() => setCounting(null)} className="p-2"><X size={20}/></button></div><div className="space-y-4"><div><label className="label" htmlFor="counted">Cantidad contada</label><input id="counted" className="field text-lg font-semibold" type="number" inputMode="decimal" min="0" step="any" autoFocus value={counted} onChange={(event) => { setCounted(event.target.value); setConfirm(false) }}/></div><div className={`rounded-lg border p-3 text-sm ${Number(counted) - Number(counting.quantity) === 0 ? 'border-slate-200 bg-slate-50' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>Diferencia: <strong>{formatQty(Number(counted) - Number(counting.quantity))} {counting.unit}</strong></div><div><label className="label" htmlFor="count-observation">Observación {Number(counted) !== Number(counting.quantity) && <span className="text-red-600">(obligatoria)</span>}</label><textarea id="count-observation" className="field min-h-20 py-2" value={observation} onChange={(event) => setObservation(event.target.value)}/></div>{confirm && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">La diferencia generará un ajuste auditable. Confirmá nuevamente.</p>}{countError && <p className="text-sm text-red-700">{countError}</p>}<div className="grid grid-cols-2 gap-2"><button className="btn-secondary" onClick={() => setCounting(null)}>Cancelar</button><button className="btn-primary" disabled={Number(counted) < 0 || (Number(counted) !== Number(counting.quantity) && !observation.trim())} onClick={async () => { if (!confirm && Number(counted) !== Number(counting.quantity)) { setConfirm(true); return } try { await api('/counts', { method:'POST', body:JSON.stringify({ product_id:counting.product_id, counted_quantity:counted, observation:observation || null, confirm_adjustment:true, idempotency_key:idempotencyKey() }) }); setRows((current) => current.map((item) => item.product_id === counting.product_id ? { ...item, quantity:counted } : item)); setCounting(null) } catch (requestError) { setCountError(requestError instanceof Error ? requestError.message : 'No se pudo registrar') } }}>{confirm ? 'Confirmar ajuste' : 'Registrar conteo'}</button></div></div></div></div>}
  </div>
}
