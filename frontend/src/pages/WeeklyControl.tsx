import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, CheckCircle2, TriangleAlert } from 'lucide-react'
import { Empty } from '../components/Empty'
import { api, formatQty, idempotencyKey } from '../lib/api'
import type { LossReason, Product, StockRow } from '../types'

type Line = { used: string; loss: string; reason: string }

export function WeeklyControl() {
  const [products, setProducts] = useState<Product[]>([])
  const [stock, setStock] = useState<StockRow[]>([])
  const [reasons, setReasons] = useState<LossReason[]>([])
  const [lines, setLines] = useState<Record<string, Line>>({})
  const [observation, setObservation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const load = () => Promise.all([
    api<Product[]>('/products'),
    api<StockRow[]>('/stock?page_size=200'),
    api<LossReason[]>('/loss-reasons?active_only=true'),
  ]).then(([productRows, stockRows, reasonRows]) => {
    setProducts(productRows.filter((product) => product.control_frequency === 'WEEKLY'))
    setStock(stockRows)
    setReasons(reasonRows)
  })

  useEffect(() => { load() }, [])

  const stockByProduct = useMemo(() => Object.fromEntries(stock.map((row) => [row.product_id, row])), [stock])
  const update = (productId: string, changes: Partial<Line>) => setLines((current) => {
    const previous = current[productId] ?? { used: '', loss: '', reason: '' }
    return { ...current, [productId]: { ...previous, ...changes } }
  })

  async function submit() {
    setError('')
    setSuccess('')
    const items = products.map((product) => ({
      product_id: product.id,
      used_quantity: lines[product.id]?.used || '0',
      loss_quantity: lines[product.id]?.loss || '0',
      loss_reason: lines[product.id]?.reason || null,
    })).filter((item) => Number(item.used_quantity) > 0 || Number(item.loss_quantity) > 0)
    if (!items.length) return setError('Cargá cuánto se usó o cuánto se perdió.')
    for (const item of items) {
      const product = products.find((row) => row.id === item.product_id)!
      const available = Number(stockByProduct[item.product_id]?.quantity ?? 0)
      if (Number(item.used_quantity) + Number(item.loss_quantity) > available) return setError(`No hay stock suficiente de ${product.name}.`)
      if (Number(item.loss_quantity) > 0 && !item.loss_reason) return setError(`Elegí el motivo de pérdida de ${product.name}.`)
    }
    setBusy(true)
    try {
      await api('/weekly-controls', { method: 'POST', body: JSON.stringify({ items, observation: observation || null, idempotency_key: idempotencyKey() }) })
      setLines({})
      setObservation('')
      setSuccess('Control semanal guardado. El stock ya fue actualizado.')
      await load()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo guardar el control semanal')
    } finally {
      setBusy(false)
    }
  }

  return <div className="space-y-5">
    <div><p className="text-sm font-medium text-brand-700">Consumo de la semana</p><h2 className="mt-1 text-2xl font-bold">Control semanal</h2><p className="mt-2 max-w-2xl text-sm text-slate-600">Cargá lo que se usó normalmente y, por separado, lo que realmente se perdió.</p></div>
    {success && <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800"><CheckCircle2 size={18}/>{success}</div>}
    {products.length ? <>
      <div className="space-y-4">{products.map((product) => {
        const row = stockByProduct[product.id]
        const line = lines[product.id] ?? { used: '', loss: '', reason: '' }
        return <article key={product.id} className="panel overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 p-4"><div><h3 className="font-bold">{product.name}</h3><p className="mt-1 text-sm text-slate-500">Disponible: {formatQty(row?.quantity ?? 0)} {row?.unit ?? ''}</p></div><span className="rounded-md bg-blue-100 px-2 py-1 text-xs font-bold text-blue-800">Semanal</span></div><div className="grid gap-4 p-4 md:grid-cols-2"><div><label className="label" htmlFor={`used-${product.id}`}>¿Cuánto se usó normalmente?</label><input id={`used-${product.id}`} className="field" type="number" min="0" step="any" value={line.used} onChange={(event) => update(product.id, { used: event.target.value })} placeholder="0"/><p className="mt-1 text-xs text-slate-500">Baja el stock, pero no cuenta como pérdida.</p></div>{product.allow_loss && <div><label className="label" htmlFor={`loss-${product.id}`}>¿Cuánto se perdió?</label><input id={`loss-${product.id}`} className="field" type="number" min="0" step="any" value={line.loss} onChange={(event) => update(product.id, { loss: event.target.value })} placeholder="0"/>{Number(line.loss) > 0 && <select aria-label={`Motivo de pérdida de ${product.name}`} className="field mt-2" value={line.reason} onChange={(event) => update(product.id, { reason: event.target.value })}><option value="">Elegir motivo</option>{reasons.map((reason) => <option key={reason.id} value={reason.name}>{reason.name}</option>)}</select>}</div>}</div></article>
      })}</div>
      <div className="panel p-5"><label className="label" htmlFor="weekly-observation">¿Querés aclarar algo? <span className="font-normal text-slate-400">(opcional)</span></label><textarea id="weekly-observation" className="field min-h-20 py-2" value={observation} onChange={(event) => setObservation(event.target.value)}/>{error && <p role="alert" className="mt-3 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"><TriangleAlert size={17}/>{error}</p>}<button type="button" className="btn-primary mt-4 w-full justify-center sm:w-auto" disabled={busy} onClick={submit}><CalendarDays size={17}/>{busy ? 'Guardando…' : 'Guardar control semanal'}</button></div>
    </> : <div className="panel"><Empty title="No hay productos semanales" description="Editá un producto y elegí «Una vez por semana»."/></div>}
  </div>
}
