import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  Boxes,
  Minus,
  Plus,
  Search,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react'
import { Empty } from '../components/Empty'
import { useAuth } from '../context/AuthContext'
import { api, formatDate, formatQty, idempotencyKey } from '../lib/api'
import type { InventoryShift, LossReason, Presentation, Product, ProductTransformation, StockRow, Unit } from '../types'

type OpenLine = { id: string; productId: string; presentationId: string; transformationId: string; quantity: string }
type CloseLine = { shiftItemId: string; remaining: string; loss: string; reason: string; observation: string; actualOutput: string }

const todayArgentina = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Buenos_Aires' }).format(new Date())
const suggestedShiftName = () => {
  const hour = Number(new Intl.DateTimeFormat('en-US', { hour: '2-digit', hour12: false, timeZone: 'America/Buenos_Aires' }).format(new Date()))
  return hour < 13 ? 'Turno mañana' : hour < 19 ? 'Turno tarde' : 'Turno noche'
}
const newOpenLine = (productId = '', presentationId = '', quantity = '', transformationId = ''): OpenLine => ({ id: crypto.randomUUID(), productId, presentationId, transformationId, quantity })
const formatBusinessDate = (value: string) => new Intl.DateTimeFormat('es-AR').format(new Date(`${value}T12:00:00`))

export function Shifts() {
  const { can } = useAuth()
  const [shifts, setShifts] = useState<InventoryShift[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [presentations, setPresentations] = useState<Presentation[]>([])
  const [stock, setStock] = useState<StockRow[]>([])
  const [lossReasons, setLossReasons] = useState<LossReason[]>([])
  const [transformations, setTransformations] = useState<ProductTransformation[]>([])
  const [units, setUnits] = useState<Unit[]>([])
  const [loading, setLoading] = useState(true)
  const [opening, setOpening] = useState(false)
  const [openStep, setOpenStep] = useState<1 | 2>(1)
  const [closing, setClosing] = useState<InventoryShift | null>(null)
  const [closeStep, setCloseStep] = useState<1 | 2>(1)
  const [name, setName] = useState('')
  const [businessDate, setBusinessDate] = useState(todayArgentina())
  const [observation, setObservation] = useState('')
  const [openLines, setOpenLines] = useState<OpenLine[]>([])
  const [productSearch, setProductSearch] = useState('')
  const [draftLine, setDraftLine] = useState<OpenLine | null>(null)
  const [closeLines, setCloseLines] = useState<CloseLine[]>([])
  const [openKey, setOpenKey] = useState(idempotencyKey())
  const [closeKey, setCloseKey] = useState(idempotencyKey())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const load = () => {
    setLoading(true)
    return Promise.all([
      api<InventoryShift[]>('/shifts?limit=100'),
      api<Product[]>('/products'),
      api<Presentation[]>('/presentations'),
      api<StockRow[]>('/stock?page_size=200'),
      api<LossReason[]>('/loss-reasons?active_only=true'),
      api<ProductTransformation[]>('/product-transformations'),
      api<Unit[]>('/units'),
    ]).then(([shiftList, productList, presentationList, stockList, reasonList, transformationList, unitList]) => {
      setShifts(shiftList)
      setProducts(productList)
      setPresentations(presentationList)
      setStock(stockList)
      setLossReasons(reasonList)
      setTransformations(transformationList)
      setUnits(unitList)
    }).finally(() => setLoading(false))
  }

  useEffect(() => { load() }, [])

  const openShifts = shifts.filter((shift) => shift.status === 'OPEN')
  const closedShifts = shifts.filter((shift) => shift.status === 'CLOSED')
  const stockByProduct = useMemo(() => Object.fromEntries(stock.map((item) => [item.product_id, item])), [stock])
  const openSummaries = useMemo(() => {
    const grouped: Record<string, { productId: string; name: string; unit: string; available: number; total: number; parts: string[] }> = {}
    for (const line of openLines) {
      if (!line.productId || !line.quantity) continue
      const product = products.find((item) => item.id === line.productId)
      const presentation = presentations.find((item) => item.id === line.presentationId)
      const quantity = Number(line.quantity)
      const factor = Number(presentation?.conversion_factor ?? 1)
      if (!product || !Number.isFinite(quantity) || quantity <= 0) continue
      const current = grouped[line.productId] ?? {
        productId: line.productId,
        name: product.name,
        unit: stockByProduct[line.productId]?.unit ?? '',
        available: Number(stockByProduct[line.productId]?.quantity ?? 0),
        total: 0,
        parts: [],
      }
      current.total += quantity * factor
      current.parts.push(`${formatQty(quantity)} × ${presentation?.name ?? 'individual'}`)
      grouped[line.productId] = current
    }
    return Object.values(grouped)
  }, [openLines, presentations, products, stockByProduct])

  function showOpening(productId?: string) {
    setName(suggestedShiftName())
    setBusinessDate(todayArgentina())
    setObservation('')
    setOpenLines([])
    setProductSearch('')
    const productTransformations = transformations.filter((item) => item.source_product_id === productId && item.active)
    setDraftLine(productId ? newOpenLine(productId, '', '', productTransformations.length === 1 ? productTransformations[0].id : '') : null)
    setOpenStep(1)
    setOpenKey(idempotencyKey())
    setError('')
    setSuccess('')
    setOpening(true)
  }

  function showClosing(shift: InventoryShift) {
    setClosing(shift)
    setCloseLines(shift.items.map((item) => ({ shiftItemId: item.id, remaining: '', loss: '0', reason: '', observation: '', actualOutput: '' })))
    setCloseStep(1)
    setObservation('')
    setCloseKey(idempotencyKey())
    setError('')
    setSuccess('')
  }

  function updateCloseLine(id: string, changes: Partial<CloseLine>) {
    setCloseLines((lines) => lines.map((line) => line.shiftItemId === id ? { ...line, ...changes } : line))
  }

  const openForms = openLines.map((line) => `${line.productId}:${line.presentationId || 'individual'}`)
  const openInvalid = !name.trim() || !businessDate || openLines.length === 0 || openLines.some((line) => {
    const presentation = presentations.find((item) => item.id === line.presentationId)
    const base = Number(line.quantity) * Number(presentation?.conversion_factor ?? 1)
    return !line.productId || !line.quantity || base <= 0
  }) || new Set(openForms).size !== openForms.length
    || openSummaries.some((summary) => summary.total > summary.available)

  const visibleProducts = products
    .filter((product) => product.active && `${product.name} ${product.internal_code}`.toLowerCase().includes(productSearch.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name))
  const draftProduct = products.find((product) => product.id === draftLine?.productId)
  const draftPresentations = presentations.filter((item) => item.product_id === draftLine?.productId && item.active && item.use_for_consumption !== false)
  const draftTransformations = transformations.filter((item) => item.source_product_id === draftLine?.productId && item.active)
  const draftTransformation = draftTransformations.find((item) => item.id === draftLine?.transformationId)
  const draftPresentation = draftPresentations.find((item) => item.id === draftLine?.presentationId)
  const draftFactor = Number(draftPresentation?.conversion_factor ?? 1)
  const draftBase = Number(draftLine?.quantity || 0) * draftFactor
  const draftExpectedOutput = draftTransformation?.expected_output_quantity
    ? draftBase * Number(draftTransformation.expected_output_quantity) / Number(draftTransformation.input_quantity)
    : null
  const draftCurrentTotal = openSummaries.find((summary) => summary.productId === draftLine?.productId)?.total ?? 0
  const draftAvailable = Number(stockByProduct[draftLine?.productId ?? '']?.quantity ?? 0)
  const draftFormKey = `${draftLine?.productId}:${draftLine?.presentationId || 'individual'}`
  const draftDuplicate = openForms.includes(draftFormKey)
  const draftInvalid = !draftLine || !draftLine.quantity || draftBase <= 0 || draftDuplicate || draftCurrentTotal + draftBase > draftAvailable || (draftTransformations.length > 0 && !draftLine.transformationId)

  function chooseProduct(productId: string) {
    const used = new Set(openLines.filter((line) => line.productId === productId).map((line) => line.presentationId || 'individual'))
    const availablePresentation = presentations.find((item) => item.product_id === productId && item.active && item.use_for_consumption !== false && !used.has(item.id))
    const productTransformations = transformations.filter((item) => item.source_product_id === productId && item.active)
    setDraftLine(newOpenLine(productId, used.has('individual') ? availablePresentation?.id ?? '' : '', '', productTransformations.length === 1 ? productTransformations[0].id : ''))
  }

  function changeDraft(changes: Partial<OpenLine>) {
    setDraftLine((current) => current ? { ...current, ...changes } : current)
  }

  function addDraft() {
    if (!draftLine || draftInvalid) return
    setOpenLines((lines) => [...lines, draftLine])
    setDraftLine(null)
    setProductSearch('')
  }

  async function submitOpening() {
    setBusy(true)
    setError('')
    try {
      await api('/shifts', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(), business_date: businessDate, observation: observation || null,
          idempotency_key: openKey,
          items: openLines.map((line) => ({ product_id: line.productId, presentation_id: line.presentationId || null, transformation_id: line.transformationId || null, quantity: line.quantity })),
        }),
      })
      setOpening(false)
      setSuccess('Mercadería enviada a producción.')
      await load()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo abrir el turno')
    } finally { setBusy(false) }
  }

  const closeInvalid = !closing || closeLines.some((line) => {
    const shiftItem = closing.items.find((item) => item.id === line.shiftItemId)
    const remaining = Number(line.remaining)
    const loss = Number(line.loss || 0)
    return line.remaining === '' || remaining < 0 || remaining > Number(shiftItem?.dispatched_quantity ?? 0) || loss < 0 || loss > remaining || (loss > 0 && !line.reason) || Boolean(shiftItem?.requires_actual_output && line.actualOutput === '')
  })

  async function submitClosing() {
    if (!closing) return
    setBusy(true)
    setError('')
    try {
      await api(`/shifts/${closing.id}/close`, {
        method: 'POST',
        body: JSON.stringify({
          idempotency_key: closeKey, observation: observation || null,
          items: closeLines.map((line) => ({
            shift_item_id: line.shiftItemId, remaining_quantity: line.remaining,
            loss_quantity: line.loss || '0', loss_reason: line.reason || null,
            observation: line.observation || null,
            actual_output_quantity: line.actualOutput || null,
          })),
        }),
      })
      setClosing(null)
      setSuccess('Turno cerrado. El stock, las devoluciones y las pérdidas fueron actualizados.')
      await load()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo cerrar el turno')
    } finally { setBusy(false) }
  }

  return (
    <div className="space-y-6">
      <section>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium text-brand-700">Producción</p>
            <h2 className="mt-1 text-2xl font-bold">¿Qué vas a enviar a producción?</h2>
            <p className="mt-2 text-sm text-slate-600">Elegí un producto para indicar la forma y la cantidad.</p>
          </div>
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17} />
            <label className="sr-only" htmlFor="production-page-search">Buscar producto</label>
            <input id="production-page-search" className="field bg-white pl-9" value={productSearch} onChange={(event) => setProductSearch(event.target.value)} placeholder="Buscar producto…" />
          </div>
        </div>

        {can('shifts.create') ? (
          visibleProducts.length ? <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{visibleProducts.map((product) => {
            const currentStock = stockByProduct[product.id]
            return <button key={product.id} type="button" onClick={() => showOpening(product.id)} className="group min-h-32 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-quiet transition hover:-translate-y-0.5 hover:border-brand-400 hover:bg-brand-50/40 focus:outline-none focus:ring-2 focus:ring-brand-500"><span className="grid h-9 w-9 place-items-center rounded-lg bg-slate-100 text-slate-600 transition group-hover:bg-brand-100 group-hover:text-brand-700"><Boxes size={19} /></span><strong className="mt-3 block leading-tight text-slate-900">{product.name}</strong><span className="mt-1 block text-xs text-slate-500">Disponible: {formatQty(currentStock?.quantity ?? 0)} {currentStock?.unit}</span></button>
          })}</div> : <p className="mt-4 rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">No encontramos productos con esa búsqueda.</p>
        ) : <p className="mt-4 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">Tu usuario puede consultar los turnos, pero no enviar mercadería a producción.</p>}
      </section>

      {success && <div role="status" className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800"><CheckCircle2 size={20} />{success}</div>}
      {!opening && !closing && error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <section>
        <div className="mb-3 flex items-center justify-between"><div><h3 className="text-lg font-bold">Turnos abiertos</h3><p className="text-sm text-slate-500">Mercadería actualmente fuera del stock general.</p></div><span className="text-sm font-semibold text-slate-500">{openShifts.length}</span></div>
        {loading ? <div className="panel p-8 text-center text-sm text-slate-500">Cargando turnos…</div> : openShifts.length ? (
          <div className="space-y-4">{openShifts.map((shift) => (
            <article key={shift.id} className="panel overflow-hidden">
              <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4 sm:flex-row sm:items-center">
                <div><div className="flex items-center gap-2"><h4 className="font-bold">{shift.name}</h4><span className="rounded-md bg-blue-100 px-2 py-1 text-[11px] font-bold uppercase text-blue-800">Abierto</span></div><p className="mt-1 text-xs text-slate-500">Fecha comercial {formatBusinessDate(shift.business_date)} · abierto {formatDate(shift.opened_at)}</p></div>
                {can('shifts.close') && <button className="btn-primary sm:ml-auto" onClick={() => showClosing(shift)}>Cerrar y contar <ArrowRight size={16} /></button>}
              </div>
              <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-sm"><thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500"><th className="px-5 py-3">Producto</th><th className="px-4 py-3">Forma de envío</th><th className="px-4 py-3 text-right">En producción</th><th className="px-5 py-3 text-right">Disponible en depósito</th></tr></thead><tbody>{shift.items.map((item) => <tr key={item.id} className="border-b border-slate-100 last:border-0"><td className="px-5 py-3 font-semibold">{item.product_name}</td><td className="px-4 py-3 text-slate-600">{formatQty(item.dispatched_original_quantity)} {item.presentation_name} × {formatQty(item.factor_used)}</td><td className="px-4 py-3 text-right font-bold text-blue-700">{formatQty(item.dispatched_quantity)} {item.unit}</td><td className="px-5 py-3 text-right font-semibold">{formatQty(stockByProduct[item.product_id]?.quantity ?? 0)} {item.unit}</td></tr>)}</tbody></table></div>
            </article>
          ))}</div>
        ) : <div className="panel"><Empty title="No hay turnos abiertos" description="Cuando envíes mercadería a producción aparecerá acá hasta su cierre." /></div>}
      </section>

      <section>
        <div className="mb-3"><h3 className="text-lg font-bold">Últimos turnos cerrados</h3><p className="text-sm text-slate-500">Resumen de consumo, devoluciones y pérdidas.</p></div>
        <div className="table-wrap">{closedShifts.length ? <table className="data-table"><thead><tr><th>Turno</th><th>Fecha</th><th className="text-right">Enviado</th><th className="text-right">Consumido</th><th className="text-right">Devuelto</th><th className="text-right">Pérdida</th><th>Cierre</th></tr></thead><tbody>{closedShifts.slice(0, 20).map((shift) => <tr key={shift.id}><td className="font-semibold">{shift.name}</td><td>{formatBusinessDate(shift.business_date)}</td><td className="text-right tabular-nums">{formatQty(shift.items.reduce((sum, item) => sum + Number(item.dispatched_quantity), 0))}</td><td className="text-right font-bold tabular-nums text-blue-700">{formatQty(shift.items.reduce((sum, item) => sum + Number(item.consumed_quantity ?? 0), 0))}</td><td className="text-right font-bold tabular-nums text-emerald-700">{formatQty(shift.items.reduce((sum, item) => sum + Number(item.returned_quantity ?? 0), 0))}</td><td className="text-right font-bold tabular-nums text-red-700">{formatQty(shift.items.reduce((sum, item) => sum + Number(item.loss_quantity ?? 0), 0))}</td><td className="whitespace-nowrap text-slate-500">{formatDate(shift.closed_at)}</td></tr>)}</tbody></table> : <Empty title="Todavía no hay cierres" description="Los turnos conciliados aparecerán en este historial." />}</div>
      </section>

      {opening && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-900/40 p-3 sm:p-6">
          <div role="dialog" aria-modal="true" aria-labelledby="open-shift-title" className="panel my-auto w-full max-w-4xl overflow-hidden">
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4 sm:px-6"><div><h3 id="open-shift-title" className="text-lg font-bold">Enviar mercadería a producción</h3><p className="mt-1 text-sm text-slate-500">Paso {openStep} de 2 · {openStep === 1 ? 'Elegir cantidades' : 'Revisar el envío'}</p></div><button aria-label="Cerrar" className="p-2" onClick={() => setOpening(false)}><X size={20} /></button></div>
            <div className="h-1 bg-slate-100"><div className="h-full bg-blue-600 transition-all" style={{ width: `${openStep * 50}%` }}/></div>
            <div className="max-h-[72vh] space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
              {openStep === 1 ? <>
              <details className="rounded-lg border border-slate-200 px-4 py-3"><summary className="cursor-pointer text-sm font-bold">Fecha y nombre del turno</summary><div className="mt-3 grid gap-4 sm:grid-cols-2"><div><label className="label" htmlFor="shift-name">Nombre</label><input id="shift-name" className="field" value={name} onChange={(event) => setName(event.target.value)} /></div><div><label className="label" htmlFor="shift-date">Fecha</label><input id="shift-date" className="field" type="date" value={businessDate} onChange={(event) => setBusinessDate(event.target.value)} /></div></div></details>
              <div className="border-t border-slate-200 pt-5">
                {!draftLine ? (
                  <div>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                      <div>
                        <h4 className="font-bold">Elegí un producto</h4>
                        <p className="mt-1 text-sm text-slate-500">Tocá el producto que vas a enviar a producción.</p>
                      </div>
                      <div className="relative w-full sm:max-w-xs">
                        <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17} />
                        <label className="sr-only" htmlFor="production-product-search">Buscar producto</label>
                        <input id="production-product-search" className="field pl-9" value={productSearch} onChange={(event) => setProductSearch(event.target.value)} placeholder="Buscar producto…" />
                      </div>
                    </div>
                    {visibleProducts.length ? (
                      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                        {visibleProducts.map((product) => {
                          const currentStock = stockByProduct[product.id]
                          const productPresentations = presentations.filter((item) => item.product_id === product.id && item.active && item.use_for_consumption !== false)
                          const usedForms = new Set(openLines.filter((line) => line.productId === product.id).map((line) => line.presentationId || 'individual'))
                          const allFormsUsed = usedForms.has('individual') && productPresentations.every((item) => usedForms.has(item.id))
                          const alreadyAdded = openLines.filter((line) => line.productId === product.id).length
                          return (
                            <button key={product.id} type="button" disabled={allFormsUsed} onClick={() => chooseProduct(product.id)} className="group min-h-32 rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-brand-400 hover:bg-brand-50/40 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50">
                              <span className="grid h-9 w-9 place-items-center rounded-lg bg-slate-100 text-slate-600 transition group-hover:bg-brand-100 group-hover:text-brand-700"><Boxes size={19} /></span>
                              <strong className="mt-3 block leading-tight text-slate-900">{product.name}</strong>
                              <span className="mt-1 block text-xs text-slate-500">Hay {formatQty(currentStock?.quantity ?? 0)} {currentStock?.unit}</span>
                              {alreadyAdded > 0 && <span className="mt-2 block text-xs font-bold text-brand-700">{alreadyAdded} {alreadyAdded === 1 ? 'forma agregada' : 'formas agregadas'}</span>}
                            </button>
                          )
                        })}
                      </div>
                    ) : <p className="mt-4 rounded-lg bg-slate-50 p-4 text-center text-sm text-slate-500">No encontramos productos con esa búsqueda.</p>}
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
                    <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:text-brand-900" onClick={() => setDraftLine(null)}><ChevronLeft size={17} /> Elegir otro producto</button>
                    <div className="mt-3 flex items-start gap-3">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-100 text-brand-700"><Boxes size={20} /></span>
                      <div><h4 className="text-lg font-bold">{draftProduct?.name}</h4><p className="text-sm text-slate-500">Disponible: {formatQty(draftAvailable)} {stockByProduct[draftLine.productId]?.unit}</p></div>
                    </div>

                    <fieldset className="mt-5">
                      <legend className="text-sm font-bold text-slate-800">¿Cómo lo vas a enviar?</legend>
                      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {[
                          { id: '', name: 'Individual', factor: 1 },
                          ...draftPresentations.map((item) => ({ id: item.id, name: item.name, factor: Number(item.conversion_factor) })),
                        ].map((form) => {
                          const used = openForms.includes(`${draftLine.productId}:${form.id || 'individual'}`)
                          const selected = draftLine.presentationId === form.id
                           return <button key={form.id || 'individual'} type="button" disabled={used} onClick={() => changeDraft({ presentationId: form.id })} className={`rounded-lg border px-3 py-3 text-left transition ${selected ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600' : 'border-slate-200 bg-white hover:border-brand-300'} disabled:cursor-not-allowed disabled:opacity-45`}><span className="block text-sm font-bold">{form.name}</span><span className="mt-0.5 block text-xs text-slate-500">Contiene {formatQty(form.factor)} {stockByProduct[draftLine.productId]?.unit}</span>{used && <span className="mt-1 block text-[11px] font-semibold text-slate-500">Ya agregada</span>}</button>
                        })}
                      </div>
                    </fieldset>

                    {draftTransformations.length > 0 && <fieldset className="mt-5"><legend className="text-sm font-bold text-slate-800">¿Qué vas a preparar?</legend><div className="mt-2 grid gap-2 sm:grid-cols-2">{draftTransformations.map((item) => { const outputUnit = units.find((unit) => unit.id === item.output_unit_id); const selected = draftLine.transformationId === item.id; return <button key={item.id} type="button" onClick={() => changeDraft({ transformationId: item.id })} className={`rounded-lg border px-3 py-3 text-left ${selected ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600' : 'border-slate-200 bg-white'}`}><span className="block text-sm font-bold">{item.output_name}</span><span className="mt-1 block text-xs text-slate-500">{item.expected_output_quantity ? `Como referencia: ${formatQty(item.input_quantity)} ${stockByProduct[draftLine.productId]?.unit} producen cerca de ${formatQty(item.expected_output_quantity)} ${outputUnit?.abbreviation ?? ''}` : 'Al cerrar, vas a anotar cuánto obtuviste.'}</span></button>})}</div></fieldset>}

                    <div className="mt-5">
                      <label className="label" htmlFor="production-quantity">¿Cuántos {draftPresentation?.name?.toLowerCase() ?? 'individuales'}?</label>
                      <div className="mt-1 flex max-w-xs items-stretch">
                        <button type="button" aria-label="Restar uno" className="grid w-11 place-items-center rounded-l-lg border border-r-0 border-slate-300 bg-white text-slate-700 hover:bg-slate-100" onClick={() => changeDraft({ quantity: String(Math.max(0, Number(draftLine.quantity || 0) - 1)) })}><Minus size={18} /></button>
                        <input id="production-quantity" className="field rounded-none text-center text-lg font-bold" type="number" min="0.000001" step="any" value={draftLine.quantity} onChange={(event) => changeDraft({ quantity: event.target.value })} placeholder="0" />
                        <button type="button" aria-label="Sumar uno" className="grid w-11 place-items-center rounded-r-lg border border-l-0 border-slate-300 bg-white text-slate-700 hover:bg-slate-100" onClick={() => changeDraft({ quantity: String(Number(draftLine.quantity || 0) + 1) })}><Plus size={18} /></button>
                      </div>
                    </div>

                    {draftLine.quantity && Number(draftLine.quantity) > 0 && <div className={`mt-4 rounded-lg border p-3 text-sm ${draftDuplicate || draftCurrentTotal + draftBase > draftAvailable ? 'border-red-200 bg-red-50 text-red-800' : 'border-brand-200 bg-brand-50 text-brand-900'}`}>{draftDuplicate ? 'Esta forma ya está agregada. Elegí otra.' : draftCurrentTotal + draftBase > draftAvailable ? `No alcanza el stock. El total sería ${formatQty(draftCurrentTotal + draftBase)} ${stockByProduct[draftLine.productId]?.unit} y hay ${formatQty(draftAvailable)}.` : <><strong>Van a salir {formatQty(draftBase)} {stockByProduct[draftLine.productId]?.unit}</strong><span className="block mt-1">Quedarán {formatQty(draftAvailable - draftCurrentTotal - draftBase)} {stockByProduct[draftLine.productId]?.unit} en el depósito.</span>{draftTransformation && <span className="mt-2 block font-semibold text-blue-800">Al cerrar vas a anotar cuánto obtuviste de {draftTransformation.output_name}{draftExpectedOutput !== null ? ` (se esperan cerca de ${formatQty(draftExpectedOutput)} ${units.find((unit) => unit.id === draftTransformation.output_unit_id)?.abbreviation ?? ''})` : ''}.</span>}</>}</div>}
                    <button type="button" className="btn-primary mt-4 w-full justify-center sm:w-auto" disabled={draftInvalid} onClick={addDraft}><Plus size={17} /> Agregar al envío</button>
                  </div>
                )}
              </div>

              {openLines.length > 0 && <div className="overflow-hidden rounded-xl border border-slate-200"><div className="border-b border-slate-200 bg-slate-50 px-4 py-3"><h4 className="font-bold">Envío preparado</h4><p className="text-xs text-slate-500">Revisá los productos antes de confirmar.</p></div><div className="divide-y divide-slate-200">{openLines.map((line, index) => {
                const product = products.find((item) => item.id === line.productId)
                const presentation = presentations.find((item) => item.id === line.presentationId)
                const total = Number(line.quantity) * Number(presentation?.conversion_factor ?? 1)
                 const transformation = transformations.find((item) => item.id === line.transformationId)
                 return <div key={line.id} className="flex items-center gap-3 px-4 py-3"><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{product?.name}</p><p className="mt-0.5 text-xs text-slate-500">{formatQty(Number(line.quantity))} {presentation?.name ?? 'individual'} = {formatQty(total)} {stockByProduct[line.productId]?.unit}</p>{transformation && <p className="mt-1 text-xs font-semibold text-blue-700">Para preparar: {transformation.output_name}</p>}</div><button type="button" aria-label={`Quitar ${product?.name ?? `producto ${index + 1}`}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700" onClick={() => setOpenLines((lines) => lines.filter((item) => item.id !== line.id))}><Trash2 size={17} /></button></div>
              })}</div></div>}

              {openSummaries.length > 0 && <div className="rounded-xl border border-blue-200 bg-blue-50 p-4"><h4 className="font-bold text-blue-950">Así quedará el stock</h4><div className="mt-3 space-y-3">{openSummaries.map((summary) => <div key={summary.productId} className="text-sm text-blue-950"><div className="flex flex-wrap items-baseline justify-between gap-2"><strong>{summary.name}</strong><span className="font-bold">Salen {formatQty(summary.total)} {summary.unit}</span></div><p className="mt-0.5 text-xs text-blue-800">{summary.parts.join(' + ')} · Quedarán {formatQty(summary.available - summary.total)} {summary.unit} en el depósito.</p></div>)}</div></div>}
              <div><label className="label" htmlFor="open-observation">Observación <span className="font-normal text-slate-400">(opcional)</span></label><textarea id="open-observation" className="field min-h-20 py-2" value={observation} onChange={(event) => setObservation(event.target.value)} /></div>
              </> : <div><h4 className="text-xl font-bold">Revisá antes de enviar</h4><p className="mt-1 text-sm text-slate-500">Esto es lo que saldrá del depósito.</p><div className="mt-4 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-slate-50">{openLines.map((line) => { const product = products.find((item) => item.id === line.productId); const presentation = presentations.find((item) => item.id === line.presentationId); const total = Number(line.quantity) * Number(presentation?.conversion_factor ?? 1); const transformation = transformations.find((item) => item.id === line.transformationId); return <div key={line.id} className="p-4"><p className="font-bold">{product?.name}</p><p className="mt-1 text-sm">Salen {formatQty(total)} {stockByProduct[line.productId]?.unit} del depósito.</p>{transformation && <p className="mt-1 text-sm font-semibold text-blue-700">Se usarán para preparar {transformation.output_name}.</p>}</div>})}</div><div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">Cuando termine la producción, tocá <strong>Cerrar y contar</strong>. La app te preguntará qué sobró, qué se perdió y cuánto se produjo.</div></div>}
              {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            </div>
            <div className="flex justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-4 sm:px-6"><button className="btn-secondary" onClick={() => openStep === 1 ? setOpening(false) : setOpenStep(1)}>{openStep === 1 ? 'Cancelar' : 'Atrás'}</button>{openStep === 1 ? <button className="btn-primary" disabled={openInvalid || Boolean(draftLine)} onClick={() => setOpenStep(2)}>Revisar envío <ArrowRight size={16}/></button> : <button className="btn-primary" disabled={busy} onClick={submitOpening}>{busy ? 'Enviando…' : 'Confirmar envío'}</button>}</div>
          </div>
        </div>
      )}

      {closing && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-900/40 p-3 sm:p-6">
          <div role="dialog" aria-modal="true" aria-labelledby="close-shift-title" className="panel my-auto w-full max-w-5xl overflow-hidden">
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4 sm:px-6"><div><h3 id="close-shift-title" className="text-lg font-bold">Cerrar {closing.name}</h3><p className="mt-1 text-sm text-slate-500">Paso {closeStep} de 2 · {closeStep === 1 ? 'Contar lo que pasó' : 'Revisar el cierre'}</p></div><button aria-label="Cerrar" className="p-2" onClick={() => setClosing(null)}><X size={20} /></button></div>
            <div className="h-1 bg-slate-100"><div className="h-full bg-emerald-600 transition-all" style={{ width: `${closeStep * 50}%` }}/></div>
            <div className="max-h-[72vh] space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
              {closeStep === 1 ? <>
              {closing.items.map((item) => {
                const line = closeLines.find((draft) => draft.shiftItemId === item.id)!
                const remaining = Number(line?.remaining || 0)
                const loss = Number(line?.loss || 0)
                const consumed = Number(item.dispatched_quantity) - remaining
                const returned = remaining - loss
                const projected = Number(stockByProduct[item.product_id]?.quantity ?? 0) + remaining - loss
                return <section key={item.id} className="overflow-hidden rounded-xl border border-slate-200"><div className="flex flex-col gap-1 border-b border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"><div><h4 className="font-bold">{item.product_name}</h4><p className="text-xs text-slate-500">Habían salido {formatQty(item.dispatched_quantity)} {item.unit}</p></div><p className="text-xs font-semibold text-slate-600">En depósito quedaron {formatQty(stockByProduct[item.product_id]?.quantity ?? 0)} {item.unit}</p></div><div className="grid gap-4 p-4 lg:grid-cols-[190px_190px_1fr]"><div><label className="label" htmlFor={`remaining-${item.id}`}>¿Cuánto quedó al final?</label><input id={`remaining-${item.id}`} className="field text-lg font-bold" type="number" min="0" max={item.dispatched_quantity} step="any" value={line?.remaining ?? ''} onChange={(event) => updateCloseLine(item.id, { remaining: event.target.value })} placeholder="0" /><p className="mt-1 text-xs text-slate-500">Contá todo lo que todavía tenés.</p></div><div><label className="label" htmlFor={`loss-${item.id}`}>¿Cuánto tuviste que tirar?</label><input id={`loss-${item.id}`} className="field text-lg font-bold" type="number" min="0" max={line?.remaining || '0'} step="any" value={line?.loss ?? '0'} onChange={(event) => updateCloseLine(item.id, { loss: event.target.value })} /></div><div><label className="label" htmlFor={`reason-${item.id}`}>¿Por qué se descartó? {loss > 0 && <span className="text-red-600">(obligatorio)</span>}</label><select id={`reason-${item.id}`} className="field" value={line?.reason ?? ''} disabled={loss <= 0} onChange={(event) => updateCloseLine(item.id, { reason: event.target.value })}><option value="">Elegir motivo</option>{lossReasons.map((reason) => <option key={reason.id} value={reason.name}>{reason.name}</option>)}</select></div>{item.output_name && <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 lg:col-span-3"><label className="label text-blue-950" htmlFor={`output-${item.id}`}>¿Cuánto obtuviste de {item.output_name}?</label><div className="mt-1 flex max-w-xs items-center gap-2"><input id={`output-${item.id}`} className="field bg-white text-lg font-bold" type="number" min="0" step="any" value={line?.actualOutput ?? ''} onChange={(event) => updateCloseLine(item.id, { actualOutput: event.target.value })} placeholder="0"/><strong className="text-blue-900">{item.output_unit}</strong></div>{item.expected_output_quantity && <p className="mt-2 text-xs text-blue-800">Como referencia, se esperaban cerca de {formatQty(item.expected_output_quantity)} {item.output_unit}. Cargá lo que obtuviste realmente.</p>}</div>}<div className="grid gap-2 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-4 lg:col-span-3"><div><p className="text-xs text-slate-500">Se usó</p><p className="font-bold text-blue-700">{formatQty(Math.max(consumed, 0))} {item.unit}</p></div><div><p className="text-xs text-slate-500">Vuelve al depósito</p><p className="font-bold text-emerald-700">{formatQty(Math.max(returned, 0))} {item.unit}</p></div><div><p className="text-xs text-slate-500">Se descarta</p><p className="font-bold text-red-700">{formatQty(loss)} {item.unit}</p></div><div><p className="text-xs text-slate-500">Quedará en stock</p><p className="font-bold">{formatQty(projected)} {item.unit}</p></div></div><div className="lg:col-span-3"><label className="label" htmlFor={`close-note-${item.id}`}>¿Querés aclarar algo? <span className="font-normal text-slate-400">(opcional)</span></label><input id={`close-note-${item.id}`} className="field" value={line?.observation ?? ''} onChange={(event) => updateCloseLine(item.id, { observation: event.target.value })} /></div></div></section>
              })}
              <div><label className="label" htmlFor="close-observation">Observación general del cierre <span className="font-normal text-slate-400">(opcional)</span></label><textarea id="close-observation" className="field min-h-20 py-2" value={observation} onChange={(event) => setObservation(event.target.value)} /></div>
              <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><TriangleAlert className="mt-0.5 shrink-0" size={17} /><p>Al confirmar se actualizará el stock y el turno no podrá volver a editarse.</p></div>
              </> : <div><h4 className="text-xl font-bold">Revisá antes de cerrar</h4><p className="mt-1 text-sm text-slate-500">La cuenta tiene que explicar todo lo que salió.</p><div className="mt-4 space-y-3">{closing.items.map((item) => { const line = closeLines.find((draft) => draft.shiftItemId === item.id)!; const remaining = Number(line.remaining); const loss = Number(line.loss || 0); const used = Number(item.dispatched_quantity) - remaining; const returned = remaining - loss; return <div key={item.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4"><p className="font-bold">{item.product_name}</p><p className="mt-2 text-sm">De {formatQty(item.dispatched_quantity)} {item.unit}: se usaron {formatQty(used)}, vuelven {formatQty(returned)} y se descartan {formatQty(loss)}.</p>{item.output_name && <p className="mt-2 text-sm font-bold text-blue-700">Se obtuvieron {formatQty(line.actualOutput)} {item.output_unit} de {item.output_name}.</p>}<p className="mt-2 text-sm font-semibold text-emerald-700"><CheckCircle2 className="mr-1 inline" size={16}/>No queda ninguna cantidad sin explicar.</p></div>})}</div></div>}
              {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            </div>
            <div className="flex justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-4 sm:px-6"><button className="btn-secondary" onClick={() => closeStep === 1 ? setClosing(null) : setCloseStep(1)}>{closeStep === 1 ? 'Cancelar' : 'Atrás'}</button>{closeStep === 1 ? <button key="review-close" className="btn-primary" disabled={closeInvalid} onClick={() => setCloseStep(2)}>Revisar cierre <ArrowRight size={16}/></button> : <button key="confirm-close" className="btn-primary" disabled={busy} onClick={submitClosing}>{busy ? 'Guardando…' : 'Confirmar cierre'}</button>}</div>
          </div>
        </div>
      )}
    </div>
  )
}
