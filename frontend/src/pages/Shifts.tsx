import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  Boxes,
  ChefHat,
  History,
  Info,
  Minus,
  Moon,
  Plus,
  Search,
  Sun,
  Sunrise,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { api, formatDate, formatQty, idempotencyKey } from '../lib/api'
import type { InventoryShift, LossReason, Presentation, Product, ProductTransformation, StockRow, Unit } from '../types'

type OpenLine = { id: string; productId: string; presentationId: string; transformationId: string; quantity: string }
type CloseLine = { shiftItemId: string; remaining: string; reusable: string; reuseProductId: string; loss: string; reason: string; observation: string; actualOutput: string; used: string; sales: Record<string, string> }

const todayArgentina = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Buenos_Aires' }).format(new Date())
const suggestedShiftPeriod = () => {
  const hour = Number(new Intl.DateTimeFormat('en-US', { hour: '2-digit', hour12: false, timeZone: 'America/Buenos_Aires' }).format(new Date()))
  return hour < 13 ? 'mañana' : hour < 19 ? 'tarde' : 'noche'
}
const suggestedShiftName = () => `Turno ${suggestedShiftPeriod()}`
const newOpenLine = (productId = '', presentationId = '', quantity = '', transformationId = ''): OpenLine => ({ id: idempotencyKey(), productId, presentationId, transformationId, quantity })
const formatBusinessDate = (value: string) => new Intl.DateTimeFormat('es-AR').format(new Date(`${value}T12:00:00`))
const decimalInput = (value: string | number) => String(value).replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1')
const formatAmount = (value: string | number, unit: string | null | undefined) => {
  const quantity = Number(value)
  const normalizedUnit = (unit ?? '').trim().toLowerCase()
  const base = `${formatQty(quantity)} ${unit ?? ''}`.trim()
  return ['g', 'gr', 'gramo', 'gramos'].includes(normalizedUnit)
    ? `${base} (${formatQty(quantity / 1000)} kg)`
    : base
}
const shiftOptions = [
  { period: 'mañana' as const, label: 'Mañana', detail: 'Primer turno del día', Icon: Sunrise },
  { period: 'tarde' as const, label: 'Tarde', detail: 'Segundo turno del día', Icon: Sun },
  { period: 'noche' as const, label: 'Noche', detail: 'Último turno del día', Icon: Moon },
]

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
  const [addingToShift, setAddingToShift] = useState<InventoryShift | null>(null)
  const [shiftPickerOpen, setShiftPickerOpen] = useState(false)
  const [pendingProductId, setPendingProductId] = useState<string | undefined>()
  const [openStep, setOpenStep] = useState<1 | 2>(1)
  const [closing, setClosing] = useState<InventoryShift | null>(null)
  const [closeStep, setCloseStep] = useState<1 | 2>(1)
  const [name, setName] = useState('')
  const [businessDate, setBusinessDate] = useState(todayArgentina())
  const [observation, setObservation] = useState('')
  const [openLines, setOpenLines] = useState<OpenLine[]>([])
  const [productSearch, setProductSearch] = useState('')
  const [showAllProducts, setShowAllProducts] = useState(false)
  const [draftLine, setDraftLine] = useState<OpenLine | null>(null)
  const [closeLines, setCloseLines] = useState<CloseLine[]>([])
  const [openKey, setOpenKey] = useState(idempotencyKey())
  const [closeKey, setCloseKey] = useState(idempotencyKey())
  const [busy, setBusy] = useState(false)
  const [reuseCreating, setReuseCreating] = useState(false)
  const [reuseCreator, setReuseCreator] = useState<{ itemId: string; name: string } | null>(null)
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
  const automaticProducts = products.filter((product) => product.active && (product.control_frequency === 'SHIFT' || (!product.control_frequency && product.auto_add_to_shift)))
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

  function quantityToControl(productId: string) {
    const product = products.find((item) => item.id === productId)
    const unit = units.find((item) => item.id === product?.base_unit_id)
    const measuredContinuously = ['masa', 'peso', 'weight', 'volumen', 'volume'].includes(unit?.unit_type.toLowerCase() ?? '')
    return measuredContinuously ? decimalInput(stockByProduct[productId]?.quantity ?? '') : ''
  }

  function showOpening(productId?: string, shiftName = suggestedShiftName()) {
    setAddingToShift(null)
    setName(shiftName)
    setBusinessDate(todayArgentina())
    setObservation('')
    setOpenLines([])
    setProductSearch('')
    const productTransformations = transformations.filter((item) => item.source_product_id === productId && item.active)
    setDraftLine(productId ? newOpenLine(productId, '', quantityToControl(productId), productTransformations.length === 1 ? productTransformations[0].id : '') : null)
    setOpenStep(1)
    setOpenKey(idempotencyKey())
    setError('')
    setSuccess('')
    setOpening(true)
  }

  function showAdding(shift: InventoryShift) {
    setAddingToShift(shift)
    setName(shift.name)
    setBusinessDate(shift.business_date)
    setObservation('')
    setOpenLines([])
    setProductSearch('')
    setDraftLine(null)
    setOpenStep(1)
    setOpenKey(idempotencyKey())
    setError('')
    setSuccess('')
    setOpening(true)
  }

  function hideOpening() {
    setOpening(false)
    setAddingToShift(null)
  }

  function requestOpening(productId?: string) {
    setPendingProductId(productId)
    setError('')
    setSuccess('')
    setShiftPickerOpen(true)
  }

  function chooseShift(period: 'mañana' | 'tarde' | 'noche') {
    setShiftPickerOpen(false)
    showOpening(pendingProductId, `Turno ${period}`)
    setPendingProductId(undefined)
  }

  function showClosing(shift: InventoryShift, itemIds?: string[]) {
    const chosenIds = new Set(itemIds ?? shift.items.filter((item) => item.status !== 'CLOSED').map((item) => item.id))
    const chosenItems = shift.items.filter((item) => item.status !== 'CLOSED' && chosenIds.has(item.id))
    if (!chosenItems.length) return
    setClosing(shift)
    setCloseLines(chosenItems.map((item) => ({ shiftItemId: item.id, remaining: item.output_name || item.automatic_control ? '0' : '', reusable: '0', reuseProductId: products.find((product) => product.id === item.product_id)?.default_reuse_product_id ?? '', loss: '0', reason: '', observation: '', actualOutput: '', used: '', sales: {} })))
    setCloseStep(1)
    setObservation('')
    setCloseKey(idempotencyKey())
    setError('')
    setSuccess('')
    setReuseCreator(null)
  }

  function updateCloseLine(id: string, changes: Partial<CloseLine>) {
    setCloseLines((lines) => lines.map((line) => line.shiftItemId === id ? { ...line, ...changes } : line))
  }

  function updateSale(shiftItemId: string, presentationId: string, quantity: string) {
    setCloseLines((lines) => lines.map((line) => line.shiftItemId === shiftItemId
      ? { ...line, sales: { ...line.sales, [presentationId]: quantity } }
      : line))
  }

  async function createReuseProduct(item: InventoryShift['items'][number]) {
    const source = products.find((product) => product.id === item.product_id)
    const productName = reuseCreator?.name.trim() ?? ''
    if (!source || !productName) return
    const slug = productName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'PRODUCTO'
    setReuseCreating(true)
    setError('')
    try {
      const created = await api<Product>('/products', {
        method: 'POST',
        body: JSON.stringify({
          internal_code: `REU-${slug}-${Date.now().toString().slice(-6)}`,
          name: productName,
          description: `Producto reutilizado de ${source.name}.`,
          category_id: source.category_id,
          base_unit_id: source.base_unit_id,
          minimum_stock: null,
          allow_return_to_stock: true,
          allow_reusable: false,
          allow_loss: true,
          presentations: [],
          transformations: [],
        }),
      })
      setProducts((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name)))
      updateCloseLine(item.id, { reuseProductId: created.id })
      setReuseCreator(null)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo crear el producto reutilizado')
    } finally {
      setReuseCreating(false)
    }
  }

  const openForms = openLines.map((line) => `${line.productId}:${line.presentationId || 'individual'}`)
  const openInvalid = !name.trim() || !businessDate || (openLines.length === 0 && (Boolean(addingToShift) || automaticProducts.length === 0)) || openLines.some((line) => {
    const presentation = presentations.find((item) => item.id === line.presentationId)
    const base = Number(line.quantity) * Number(presentation?.conversion_factor ?? 1)
    return !line.productId || !line.quantity || base <= 0
  }) || new Set(openForms).size !== openForms.length
    || openSummaries.some((summary) => summary.total > summary.available)

  const matchingProducts = products
    .filter((product) => product.active && product.control_frequency !== 'SHIFT' && !(!product.control_frequency && product.auto_add_to_shift) && `${product.name} ${product.internal_code}`.toLowerCase().includes(productSearch.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name))
  const productionProductIds = new Set([
    ...transformations.filter((item) => item.active).map((item) => item.source_product_id),
    ...openShifts.flatMap((shift) => shift.items.map((item) => item.product_id)),
  ])
  const suggestedProducts = matchingProducts.filter((product) => product.allow_reusable || productionProductIds.has(product.id))
  const visibleProducts = showAllProducts || productSearch.trim() || suggestedProducts.length === 0 ? matchingProducts : suggestedProducts
  const draftProduct = products.find((product) => product.id === draftLine?.productId)
  const draftUnit = units.find((unit) => unit.id === draftProduct?.base_unit_id)
  const draftUsesContinuousUnit = ['masa', 'peso', 'weight', 'volumen', 'volume'].includes(draftUnit?.unit_type.toLowerCase() ?? '')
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
    const presentationId = used.has('individual') ? availablePresentation?.id ?? '' : ''
    setDraftLine(newOpenLine(productId, presentationId, presentationId ? '' : quantityToControl(productId), productTransformations.length === 1 ? productTransformations[0].id : ''))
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
      await api(addingToShift ? `/shifts/${addingToShift.id}/items` : '/shifts', {
        method: 'POST',
        body: JSON.stringify(addingToShift ? {
          observation: observation || null,
          idempotency_key: openKey,
          items: openLines.map((line) => ({ product_id: line.productId, presentation_id: line.presentationId || null, transformation_id: line.transformationId || null, quantity: line.quantity })),
        } : {
          name: name.trim(), business_date: businessDate, observation: observation || null,
          idempotency_key: openKey,
          items: openLines.map((line) => ({ product_id: line.productId, presentation_id: line.presentationId || null, transformation_id: line.transformationId || null, quantity: line.quantity })),
        }),
      })
      hideOpening()
      setSuccess(addingToShift ? `Productos agregados a ${addingToShift.name}.` : 'Mercadería enviada a cocina.')
      await load()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo comenzar la producción')
    } finally { setBusy(false) }
  }

  function closeLineIssue(line: CloseLine, shiftItem?: InventoryShift['items'][number]) {
    if (!shiftItem) return 'No se encontró el producto de este turno.'
    const product = products.find((item) => item.id === shiftItem.product_id)
    const remaining = Number(line.remaining)
    const reusable = Number(line.reusable || 0)
    const loss = Number(line.loss || 0)
    const sold = presentations
      .filter((item) => item.product_id === shiftItem.product_id && item.active && item.use_for_sale)
      .reduce((total, item) => total + Number(line.sales[item.id] || 0) * Number(item.conversion_factor), 0)
    if (shiftItem.automatic_control) {
      const used = Number(line.used || 0)
      if (!Number.isFinite(used) || used < 0) return 'Usá una cantidad válida.'
      if (used + sold > Number(stockByProduct[shiftItem.product_id]?.quantity ?? 0)) return 'La cantidad supera el stock disponible.'
      return ''
    }
    if (line.remaining === '') return 'Contá cuánto quedó al final.'
    if (![remaining, reusable, loss].every(Number.isFinite)) return 'Usá cantidades válidas.'
    if (remaining < 0 || remaining > Number(shiftItem.dispatched_quantity)) return 'El sobrante no puede superar lo enviado.'
    if (sold > Number(shiftItem.dispatched_quantity)) return 'Lo vendido no puede superar lo enviado a cocina.'
    if (reusable < 0 || loss < 0 || reusable + loss > remaining) return 'Reutilización y descarte no pueden superar el sobrante.'
    if (remaining - reusable - loss > 0 && !product?.allow_return_to_stock) return 'Este producto no vuelve al depósito. Marcá el sobrante como reutilizado o descartado.'
    if (reusable > 0 && !line.reuseProductId) return 'Elegí el producto que recibe la reutilización.'
    if (loss > 0 && !line.reason) return 'Elegí el motivo del descarte.'
    if (shiftItem.requires_actual_output && line.actualOutput === '') return 'Indicá cuánto se obtuvo en la producción.'
    if (line.actualOutput !== '' && (!Number.isFinite(Number(line.actualOutput)) || Number(line.actualOutput) < 0)) return 'El resultado de producción debe ser una cantidad válida.'
    return ''
  }

  function saleConsumptionTotals(item: InventoryShift['items'][number], line: CloseLine) {
    const totals: Record<string, number> = {}
    presentations
      .filter((form) => form.product_id === item.product_id && form.active && form.use_for_sale)
      .forEach((form) => {
        const sold = Number(line.sales[form.id] || 0)
        ;(form.consumption_rules ?? []).forEach((rule) => {
          totals[rule.product_id] = (totals[rule.product_id] ?? 0) + sold * Number(rule.quantity)
        })
      })
    return totals
  }

  const closeInvalid = !closing || closeLines.some((line) => {
    const shiftItem = closing.items.find((item) => item.id === line.shiftItemId)
    return Boolean(closeLineIssue(line, shiftItem))
  })
  const closingItems = closing?.items.filter((item) => closeLines.some((line) => line.shiftItemId === item.id)) ?? []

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
            reusable_quantity: line.reusable || '0',
            reuse_product_id: line.reuseProductId || null,
            loss_quantity: line.loss || '0', loss_reason: line.reason || null,
            observation: line.observation || null,
            actual_output_quantity: line.actualOutput || null,
            used_quantity: line.used || '0',
            sales: Object.entries(line.sales)
              .filter(([, quantity]) => Number(quantity) > 0)
              .map(([presentationId, quantity]) => ({ presentation_id: presentationId, quantity })),
          })),
        }),
      })
      setClosing(null)
      setSuccess(closingItems.length === closing.items.filter((item) => item.status !== 'CLOSED').length
        ? 'Turno cerrado. El stock fue actualizado.'
        : 'Productos cerrados. El resto del turno sigue abierto.')
      await load()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo guardar el resultado')
    } finally { setBusy(false) }
  }

  return (
    <div className="space-y-6">
      {success && <div role="status" className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800"><CheckCircle2 size={20} />{success}</div>}
      {!opening && !closing && error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <section>
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-sm font-medium text-brand-700">Producción del día</p><h2 className="mt-1 text-2xl font-bold">En cocina ahora</h2><p className="mt-1 text-sm text-slate-500">Lo que salió del depósito y todavía está en preparación.</p></div><div className="flex items-center gap-2">{openShifts.length > 0 && <span className="rounded-lg bg-blue-50 px-3 py-2 text-sm font-bold text-blue-700">{openShifts.length} {openShifts.length === 1 ? 'abierto' : 'abiertos'}</span>}{can('shifts.create') && <button type="button" className="btn-primary" onClick={() => requestOpening()}><Plus size={17}/> Iniciar turno</button>}</div></div>
        {loading ? <div className="panel p-8 text-center text-sm text-slate-500">Cargando producción…</div> : openShifts.length ? (
          <div className="space-y-4">{openShifts.map((shift) => (
            <article key={shift.id} className="overflow-hidden rounded-xl border border-blue-200 bg-white shadow-quiet">
              <div className="flex flex-col gap-3 border-b border-blue-100 bg-blue-50/60 px-5 py-4 sm:flex-row sm:items-center">
                <div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-blue-100 text-blue-700"><ChefHat size={21}/></span><div><div className="flex flex-wrap items-center gap-2"><h3 className="font-bold">{shift.name}</h3><span className="rounded-md bg-blue-100 px-2 py-1 text-[11px] font-bold uppercase text-blue-800">En preparación</span></div><p className="mt-1 text-xs text-slate-500">Comenzó {formatDate(shift.opened_at)}</p></div></div>
                <div className="flex flex-wrap gap-2 sm:ml-auto">
                  {can('shifts.create') && <button className="btn-secondary" onClick={() => showAdding(shift)}><Plus size={16} /> Agregar productos</button>}
                  {can('shifts.close') && <button className="btn-primary" onClick={() => showClosing(shift)}>Cerrar todo lo pendiente <ArrowRight size={16} /></button>}
                </div>
              </div>
              <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">{shift.items.map((item) => <div key={item.id} className={`rounded-lg border p-4 ${item.status === 'CLOSED' ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50'}`}><div className="flex items-start justify-between gap-2"><p className="font-bold">{item.product_name}</p><span className={`rounded-md px-2 py-1 text-[10px] font-bold uppercase ${item.status === 'CLOSED' ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'}`}>{item.status === 'CLOSED' ? 'Cerrado' : 'Pendiente'}</span></div>{item.automatic_control && item.status !== 'CLOSED' ? <p className="mt-3 text-sm font-semibold text-blue-700">Cargá lo vendido o usado al cerrar.</p> : <><p className={`mt-2 text-lg font-bold ${item.status === 'CLOSED' ? 'text-emerald-700' : 'text-blue-700'}`}>{formatQty(item.dispatched_quantity)} {item.unit} <span className="text-sm font-normal text-slate-500">{item.status === 'CLOSED' ? 'controlados' : 'en cocina'}</span></p><p className="mt-1 text-xs text-slate-500">{item.automatic_control ? 'Cantidad registrada al cierre' : `Se enviaron ${formatQty(item.dispatched_original_quantity)} ${item.presentation_name}`}</p></>}{item.output_name && item.status !== 'CLOSED' && <p className="mt-3 border-t border-slate-200 pt-3 text-xs font-semibold text-blue-800">Al terminar vas a anotar cuánto obtuviste de {item.output_name}.</p>}{item.status !== 'CLOSED' && can('shifts.close') && <button type="button" className="btn-secondary mt-4 w-full justify-center" onClick={() => showClosing(shift, [item.id])}>Cerrar este producto <ArrowRight size={15}/></button>}</div>)}</div>
            </article>
          ))}</div>
        ) : <div className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-6"><div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-lg bg-slate-100 text-slate-500"><ChefHat size={20}/></span><div><h3 className="font-bold">Todavía no hay nada en cocina</h3><p className="mt-1 text-sm text-slate-500">Tocá <strong>Iniciar turno</strong> para comenzar.</p></div></div></div>}
      </section>

      <section>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><h2 className="text-2xl font-bold">¿Qué vas a preparar?</h2><p className="mt-1 text-sm text-slate-500">Mostramos primero los productos configurados para cocina.</p></div><div className="relative w-full sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17}/><label className="sr-only" htmlFor="production-page-search">Buscar producto</label><input id="production-page-search" className="field bg-white pl-9" value={productSearch} onChange={(event) => setProductSearch(event.target.value)} placeholder="Buscar producto…"/></div></div>
        {can('shifts.create') ? visibleProducts.length ? <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{visibleProducts.map((product) => { const currentStock = stockByProduct[product.id]; const quantity = Number(currentStock?.quantity ?? 0); const transforms = transformations.filter((item) => item.source_product_id === product.id && item.active); return <button key={product.id} type="button" disabled={quantity <= 0} onClick={() => requestOpening(product.id)} className="group min-h-36 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-quiet transition hover:-translate-y-0.5 hover:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-55"><span className="grid h-10 w-10 place-items-center rounded-lg bg-blue-50 text-blue-700"><ChefHat size={20}/></span><strong className="mt-3 block leading-tight">{product.name}</strong><span className={`mt-1 block text-xs font-semibold ${quantity > 0 ? 'text-slate-500' : 'text-red-600'}`}>{quantity > 0 ? `Hay ${formatQty(quantity)} ${currentStock?.unit}` : 'Sin stock disponible'}</span>{transforms.length > 0 && <span className="mt-3 block text-[11px] font-bold text-blue-700">Prepara {transforms.map((item) => item.output_name).join(', ')}</span>}</button>})}</div> : <p className="mt-4 rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">No encontramos productos con esa búsqueda.</p> : <p className="mt-4 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">Tu usuario puede consultar la producción, pero no enviar mercadería a cocina.</p>}
        {!productSearch && matchingProducts.length > suggestedProducts.length && <button type="button" className="btn-secondary mt-4" onClick={() => setShowAllProducts((value) => !value)}>{showAllProducts ? 'Mostrar solamente los de cocina' : `Ver todos los productos (${matchingProducts.length})`}</button>}
      </section>

      <details className="panel overflow-hidden"><summary className="flex cursor-pointer list-none items-center gap-3 p-5"><span className="grid h-10 w-10 place-items-center rounded-lg bg-slate-100 text-slate-600"><History size={20}/></span><span className="flex-1"><strong className="block">Producciones anteriores</strong><span className="mt-1 block text-sm font-normal text-slate-500">Consultá lo enviado, usado, reutilizado, devuelto y descartado.</span></span><span className="text-sm font-bold text-slate-500">{closedShifts.length}</span></summary><div className="border-t border-slate-200">{closedShifts.length ? <div className="divide-y divide-slate-200">{closedShifts.slice(0,20).map((shift) => <article key={shift.id} className="p-5"><div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="font-bold">{shift.name}</h3><span className="text-xs text-slate-500">{formatBusinessDate(shift.business_date)} · {formatDate(shift.closed_at)}</span></div><div className="mt-3 grid gap-2 sm:grid-cols-2">{shift.items.map((item) => <div key={item.id} className="rounded-lg bg-slate-50 p-3 text-sm"><strong>{item.product_name}</strong><p className="mt-1 text-xs leading-5 text-slate-600">Enviado {formatQty(item.dispatched_quantity)} {item.unit} · Usado {formatQty(item.consumed_quantity ?? 0)} · Volvió {formatQty(item.returned_quantity ?? 0)} · Reutilizado {formatQty(item.reusable_quantity ?? 0)}{item.reuse_destination ? ` para ${item.reuse_destination}` : ''} · Pérdida {formatQty(item.loss_quantity ?? 0)}</p></div>)}</div></article>)}</div> : <p className="p-6 text-center text-sm text-slate-500">Todavía no hay producciones terminadas.</p>}</div></details>

      {shiftPickerOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-900/45 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="shift-picker-title" className="panel my-auto w-full max-w-2xl overflow-hidden">
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4 sm:px-6"><div><p className="text-sm font-medium text-brand-700">Iniciar turno</p><h3 id="shift-picker-title" className="mt-1 text-xl font-bold">¿Qué turno vas a comenzar?</h3><p className="mt-1 text-sm text-slate-500">Elegí una opción. Después vas a seleccionar la mercadería.</p></div><button type="button" aria-label="Cerrar" className="p-2" onClick={() => { setShiftPickerOpen(false); setPendingProductId(undefined) }}><X size={20}/></button></div>
            <div className="grid gap-3 p-5 sm:grid-cols-3 sm:p-6">{shiftOptions.map(({ period, label, detail, Icon }) => {
              const recommended = suggestedShiftPeriod() === period
              return <button key={period} type="button" onClick={() => chooseShift(period)} className="group rounded-xl border border-slate-200 bg-white p-5 text-left transition hover:border-blue-500 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-500"><span className="grid h-11 w-11 place-items-center rounded-lg bg-blue-50 text-blue-700 group-hover:bg-blue-100"><Icon size={22}/></span><span className="mt-4 flex items-center gap-2"><strong className="text-lg">{label}</strong>{recommended && <span className="rounded-md bg-emerald-100 px-2 py-1 text-[10px] font-bold uppercase text-emerald-800">Ahora</span>}</span><span className="mt-1 block text-sm text-slate-500">{detail}</span></button>
            })}</div>
            <div className="border-t border-slate-200 bg-slate-50 px-5 py-4 text-right"><button type="button" className="btn-secondary" onClick={() => { setShiftPickerOpen(false); setPendingProductId(undefined) }}>Cancelar</button></div>
          </div>
        </div>
      )}

      {opening && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-900/40 p-3 sm:p-6">
          <div role="dialog" aria-modal="true" aria-labelledby="open-shift-title" className="panel my-auto w-full max-w-4xl overflow-hidden">
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4 sm:px-6"><div><h3 id="open-shift-title" className="text-lg font-bold">{addingToShift ? `Agregar productos a ${addingToShift.name}` : 'Enviar mercadería a cocina'}</h3><p className="mt-1 text-sm text-slate-500">Paso {openStep} de 2 · {openStep === 1 ? 'Elegir cantidades' : 'Revisar lo que sale'}</p></div><button aria-label="Cerrar" className="p-2" onClick={hideOpening}><X size={20} /></button></div>
            <div className="h-1 bg-slate-100"><div className="h-full bg-blue-600 transition-all" style={{ width: `${openStep * 50}%` }}/></div>
            <div className="max-h-[72vh] space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
              {openStep === 1 ? <>
              {!addingToShift && <details className="rounded-lg border border-slate-200 px-4 py-3"><summary className="cursor-pointer text-sm font-bold">Nombre y fecha de esta producción</summary><div className="mt-3 grid gap-4 sm:grid-cols-2"><div><label className="label" htmlFor="shift-name">Nombre</label><input id="shift-name" className="field" value={name} onChange={(event) => setName(event.target.value)} /></div><div><label className="label" htmlFor="shift-date">Fecha</label><input id="shift-date" className="field" type="date" value={businessDate} onChange={(event) => setBusinessDate(event.target.value)} /></div></div></details>}
              {!addingToShift && automaticProducts.length > 0 && <div className="rounded-xl border border-blue-200 bg-blue-50 p-4"><p className="font-bold text-blue-950">Se agregarán automáticamente</p><p className="mt-1 text-sm text-blue-800">{automaticProducts.map((product) => product.name).join(', ')}. La cantidad se cargará al cerrar.</p></div>}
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

                    {draftPresentations.length > 0 && <fieldset className="mt-5">
                      <legend className="text-sm font-bold text-slate-800">¿Cómo lo vas a enviar?</legend>
                      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {[
                          { id: '', name: draftUsesContinuousUnit ? `Por ${draftUnit?.name ?? 'unidad base'}` : 'Individual', factor: 1 },
                          ...draftPresentations.map((item) => ({ id: item.id, name: item.name, factor: Number(item.conversion_factor) })),
                        ].map((form) => {
                          const used = openForms.includes(`${draftLine.productId}:${form.id || 'individual'}`)
                          const selected = draftLine.presentationId === form.id
                           return <button key={form.id || 'individual'} type="button" disabled={used} onClick={() => changeDraft({ presentationId: form.id })} className={`rounded-lg border px-3 py-3 text-left transition ${selected ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600' : 'border-slate-200 bg-white hover:border-brand-300'} disabled:cursor-not-allowed disabled:opacity-45`}><span className="block text-sm font-bold">{form.name}</span><span className="mt-0.5 block text-xs text-slate-500">Contiene {formatQty(form.factor)} {stockByProduct[draftLine.productId]?.unit}</span>{used && <span className="mt-1 block text-[11px] font-semibold text-slate-500">Ya agregada</span>}</button>
                        })}
                      </div>
                    </fieldset>}

                    {draftTransformations.length > 0 && <fieldset className="mt-5"><legend className="text-sm font-bold text-slate-800">¿Qué vas a preparar?</legend><div className="mt-2 grid gap-2 sm:grid-cols-2">{draftTransformations.map((item) => { const outputUnit = units.find((unit) => unit.id === item.output_unit_id); const selected = draftLine.transformationId === item.id; return <button key={item.id} type="button" onClick={() => changeDraft({ transformationId: item.id })} className={`rounded-lg border px-3 py-3 text-left ${selected ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600' : 'border-slate-200 bg-white'}`}><span className="block text-sm font-bold">{item.output_name}</span><span className="mt-1 block text-xs text-slate-500">{item.expected_output_quantity ? `Como referencia: ${formatQty(item.input_quantity)} ${stockByProduct[draftLine.productId]?.unit} producen cerca de ${formatQty(item.expected_output_quantity)} ${outputUnit?.abbreviation ?? ''}` : 'Al cerrar, vas a anotar cuánto obtuviste.'}</span></button>})}</div></fieldset>}

                    <div className="mt-5">
                      <label className="label" htmlFor="production-quantity">{draftPresentation ? `¿Cuántos ${draftPresentation.name.toLowerCase()}?` : draftUsesContinuousUnit ? `¿Cuántos ${draftUnit?.abbreviation ?? ''} vas a controlar en este turno?` : '¿Cuántos individuales?'}</label>
                      <div className="mt-1 flex max-w-xs items-stretch">
                        <button type="button" aria-label="Restar uno" className="grid w-11 place-items-center rounded-l-lg border border-r-0 border-slate-300 bg-white text-slate-700 hover:bg-slate-100" onClick={() => changeDraft({ quantity: String(Math.max(0, Number(draftLine.quantity || 0) - 1)) })}><Minus size={18} /></button>
                        <input id="production-quantity" className="field rounded-none text-center text-lg font-bold" type="number" min="0.000001" step="any" value={draftLine.quantity} onChange={(event) => changeDraft({ quantity: event.target.value })} placeholder="0" />
                        <button type="button" aria-label="Sumar uno" className="grid w-11 place-items-center rounded-r-lg border border-l-0 border-slate-300 bg-white text-slate-700 hover:bg-slate-100" onClick={() => changeDraft({ quantity: String(Number(draftLine.quantity || 0) + 1) })}><Plus size={18} /></button>
                      </div>
                      {draftUsesContinuousUnit && !draftPresentation && <button type="button" className="mt-2 text-sm font-bold text-brand-700 hover:text-brand-900" onClick={() => changeDraft({ quantity: String(Math.max(draftAvailable - draftCurrentTotal, 0)) })}>Usar todo el stock disponible: {formatQty(Math.max(draftAvailable - draftCurrentTotal, 0))} {draftUnit?.abbreviation}</button>}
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
              </> : <div><h4 className="text-xl font-bold">Revisá antes de abrir</h4><p className="mt-1 text-sm text-slate-500">Productos manuales y automáticos del turno.</p>{openLines.length > 0 && <div className="mt-4 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-slate-50">{openLines.map((line) => { const product = products.find((item) => item.id === line.productId); const presentation = presentations.find((item) => item.id === line.presentationId); const total = Number(line.quantity) * Number(presentation?.conversion_factor ?? 1); const transformation = transformations.find((item) => item.id === line.transformationId); return <div key={line.id} className="p-4"><p className="font-bold">{product?.name}</p><p className="mt-1 text-sm">Salen {formatQty(total)} {stockByProduct[line.productId]?.unit} del depósito.</p>{transformation && <p className="mt-1 text-sm font-semibold text-blue-700">Se usarán para preparar {transformation.output_name}.</p>}</div>})}</div>}{!addingToShift && automaticProducts.length > 0 && <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-4"><p className="font-bold text-blue-950">Control automático</p><p className="mt-1 text-sm text-blue-800">{automaticProducts.map((product) => product.name).join(', ')}. No se descuenta nada ahora.</p></div>}<div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">Cuando termine, tocá <strong>Cerrar producto</strong> y cargá el resultado.</div></div>}
              {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            </div>
            <div className="flex justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-4 sm:px-6"><button className="btn-secondary" onClick={() => openStep === 1 ? hideOpening() : setOpenStep(1)}>{openStep === 1 ? 'Cancelar' : 'Atrás'}</button>{openStep === 1 ? <button className="btn-primary" disabled={openInvalid || Boolean(draftLine)} onClick={() => setOpenStep(2)}>Revisar lo que sale <ArrowRight size={16}/></button> : <button className="btn-primary" disabled={busy} onClick={submitOpening}>{busy ? 'Enviando…' : addingToShift ? 'Agregar al turno' : 'Enviar a cocina'}</button>}</div>
          </div>
        </div>
      )}

      {closing && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-900/40 p-3 sm:p-6">
          <div role="dialog" aria-modal="true" aria-labelledby="close-shift-title" className="panel my-auto w-full max-w-5xl overflow-hidden">
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4 sm:px-6"><div><p className="text-sm font-medium text-brand-700">Cerrar productos</p><h3 id="close-shift-title" className="mt-1 text-lg font-bold">{closing.name}</h3><p className="mt-1 text-sm text-slate-500">Paso {closeStep} de 2 · {closeStep === 1 ? 'Contar lo que quedó' : 'Revisar el resultado'} · {closingItems.length} {closingItems.length === 1 ? 'producto' : 'productos'}</p></div><button aria-label="Cerrar" className="p-2" onClick={() => setClosing(null)}><X size={20} /></button></div>
            <div className="h-1 bg-slate-100"><div className="h-full bg-emerald-600 transition-all" style={{ width: `${closeStep * 50}%` }}/></div>
            <div className="max-h-[72vh] space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
              {closeStep === 1 ? <>
              <div className="flex gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950"><Info className="mt-0.5 shrink-0" size={17}/><p>{closingItems.some((item) => item.output_name) ? <><strong>Completá las cantidades del proceso:</strong> cuánto quedó sin usar del producto original, cuánto producto preparado obtuviste y qué parte del sobrante se reutiliza o se descarta.</> : <><strong>Primero anotá lo vendido y después pesá o contá lo que quedó.</strong> La app comparará ambas cantidades automáticamente.</>}</p></div>
              {closingItems.map((item) => {
                const line = closeLines.find((draft) => draft.shiftItemId === item.id)!
                const remaining = Number(line?.remaining || 0)
                const reusableQuantity = Number(line?.reusable || 0)
                const loss = Number(line?.loss || 0)
                const consumed = Number(item.dispatched_quantity) - remaining
                const returned = Math.max(remaining - reusableQuantity - loss, 0)
                const projected = Number(stockByProduct[item.product_id]?.quantity ?? 0) + returned
                const saleForms = presentations.filter((form) => form.product_id === item.product_id && form.active && form.use_for_sale)
                const soldTotal = saleForms.reduce((total, form) => total + Number(line?.sales[form.id] || 0) * Number(form.conversion_factor), 0)
                const consumptionTotals = saleConsumptionTotals(item, line)
                const expectedRemaining = Math.max(Number(item.dispatched_quantity) - soldTotal, 0)
                const stockDifference = line?.remaining === '' ? null : remaining - expectedRemaining
                if (item.automatic_control) {
                  const directUsed = Number(line?.used || 0)
                  const totalUsed = directUsed + soldTotal
                  const available = Number(stockByProduct[item.product_id]?.quantity ?? 0)
                  return <section key={item.id} className="overflow-hidden rounded-xl border border-blue-200"><div className="border-b border-blue-200 bg-blue-50 px-4 py-3"><h4 className="font-bold text-blue-950">{item.product_name}</h4><p className="mt-1 text-xs text-blue-800">Disponible: {formatQty(available)} {item.unit}</p></div><div className="space-y-4 p-4"><div><label className="label" htmlFor={`used-${item.id}`}>¿Cuántos {item.unit} se vendieron o usaron directamente?</label><input id={`used-${item.id}`} className="field max-w-xs text-lg font-bold" type="number" min="0" step="any" value={line?.used ?? ''} onChange={(event) => updateCloseLine(item.id, { used: event.target.value })} placeholder="0"/></div>{saleForms.length > 0 && <div className="rounded-xl border border-violet-200 bg-violet-50 p-4"><h5 className="font-bold text-violet-950">Otras formas de venta</h5><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{saleForms.map((form) => <div key={form.id}><label className="label text-violet-950" htmlFor={`sale-${item.id}-${form.id}`}>{form.name}</label><input id={`sale-${item.id}-${form.id}`} className="field bg-white text-lg font-bold" type="number" min="0" step="1" value={line?.sales[form.id] ?? ''} onChange={(event) => updateSale(item.id, form.id, event.target.value)} placeholder="0"/><p className="mt-1 text-xs text-violet-700">Cada uno descuenta {formatAmount(form.conversion_factor, item.unit)}</p></div>)}</div></div>}{Object.keys(consumptionTotals).length > 0 && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><strong>Además se descontará por estas ventas:</strong>{Object.entries(consumptionTotals).map(([productId, quantity]) => <p key={productId} className="mt-1">{formatQty(quantity)} {products.find((candidate) => candidate.id === productId)?.name ?? 'producto'}</p>)}</div>}<div className={`rounded-lg border p-4 ${totalUsed <= available ? 'border-emerald-200 bg-emerald-50' : 'border-red-200 bg-red-50'}`}><p className="text-xs text-slate-600">Se descontará del stock</p><p className="mt-1 text-xl font-bold">{formatAmount(totalUsed, item.unit)}</p><p className="mt-1 text-sm">Quedarán {formatAmount(Math.max(available - totalUsed, 0), item.unit)}.</p></div><div><label className="label" htmlFor={`close-note-${item.id}`}>¿Querés aclarar algo? <span className="font-normal text-slate-400">(opcional)</span></label><input id={`close-note-${item.id}`} className="field" value={line?.observation ?? ''} onChange={(event) => updateCloseLine(item.id, { observation: event.target.value })}/></div>{closeLineIssue(line, item) && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">{closeLineIssue(line, item)}</p>}</div></section>
                }
                const reusableProduct = Boolean(products.find((product) => product.id === item.product_id)?.allow_reusable)
                const returnsToStock = Boolean(products.find((product) => product.id === item.product_id)?.allow_return_to_stock)
                const reuseTargets = products.filter((product) => product.active && product.id !== item.product_id && product.base_unit_id === products.find((source) => source.id === item.product_id)?.base_unit_id)
                const reuseTarget = products.find((product) => product.id === line?.reuseProductId)
                return (
                  <section key={item.id} className="overflow-hidden rounded-xl border border-slate-200">
                    <div className="flex flex-col gap-1 border-b border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2"><h4 className="font-bold">{item.product_name}</h4>{reusableProduct && <span className="rounded-md bg-blue-100 px-2 py-1 text-[10px] font-bold uppercase text-blue-800">Permite reutilizar</span>}</div>
                        <p className="text-xs text-slate-500">Habían salido {formatQty(item.dispatched_quantity)} {item.unit}</p>
                      </div>
                      <p className="text-xs font-semibold text-slate-600">En depósito quedaron {formatQty(stockByProduct[item.product_id]?.quantity ?? 0)} {item.unit}</p>
                    </div>
                    <div className="grid gap-4 p-4 lg:grid-cols-3">
                      {saleForms.length > 0 && <div className="rounded-xl border border-violet-200 bg-violet-50 p-4 lg:col-span-3">
                        <h5 className="font-bold text-violet-950">¿Cuánto se vendió de cada opción?</h5>
                        <p className="mt-1 text-xs text-violet-800">Ingresá solamente las cantidades vendidas. La app las convertirá a {item.unit}.</p>
                        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{saleForms.map((form) => <div key={form.id}><label className="label text-violet-950" htmlFor={`sale-${item.id}-${form.id}`}>{form.name}</label><input id={`sale-${item.id}-${form.id}`} className="field bg-white text-lg font-bold" type="number" min="0" step="1" value={line?.sales[form.id] ?? ''} onChange={(event) => updateSale(item.id, form.id, event.target.value)} placeholder="0"/><p className="mt-1 text-xs text-violet-700">Cada uno descuenta {formatAmount(form.conversion_factor, item.unit)}</p></div>)}</div>
                        <div className="mt-4 grid gap-2 rounded-lg bg-white p-3 text-sm sm:grid-cols-2"><div><p className="text-xs text-slate-500">Total vendido</p><p className="font-bold text-violet-800">{formatAmount(soldTotal, item.unit)}</p></div><div><p className="text-xs text-slate-500">Deberían quedar</p><p className="font-bold">{formatAmount(expectedRemaining, item.unit)}</p></div></div>
                      </div>}
                      <div className={item.output_name ? 'rounded-xl border border-amber-200 bg-amber-50 p-4 lg:col-span-3' : ''}>
                        <label className="label" htmlFor={`remaining-${item.id}`}>{item.output_name ? `¿Cuánto ${item.product_name} quedó sin usar?` : '¿Cuánto quedó al final?'}</label>
                        <input id={`remaining-${item.id}`} className="field text-lg font-bold" type="number" min="0" max={item.dispatched_quantity} step="any" value={line?.remaining ?? ''} onChange={(event) => updateCloseLine(item.id, { remaining: event.target.value })} placeholder="0" />
                        <p className="mt-1 text-xs text-slate-600">{item.output_name ? `Dejá 0 si usaste todo. Acá va solamente ${item.product_name} original; el producto preparado se carga abajo.` : 'Contá todo lo que sobró.'}{!returnsToStock && ' Este producto no puede volver al depósito.'}</p>
                      </div>
                      {reusableProduct && <div>
                        <label className="label" htmlFor={`reusable-${item.id}`}>¿Cuánto de lo que quedó se reutiliza?</label>
                        <input id={`reusable-${item.id}`} className="field text-lg font-bold" type="number" min="0" max={Math.max(remaining - loss, 0)} step="any" value={line?.reusable ?? '0'} onChange={(event) => updateCloseLine(item.id, { reusable: event.target.value })} />
                        <p className="mt-1 text-xs text-slate-500">Ejemplo: pollo seco para picadillo.</p>
                      </div>}
                      <div>
                        <label className="label" htmlFor={`loss-${item.id}`}>¿Cuánto de lo que quedó se descarta?</label>
                        <input id={`loss-${item.id}`} className="field text-lg font-bold" type="number" min="0" max={Math.max(remaining - reusableQuantity, 0)} step="any" value={line?.loss ?? '0'} onChange={(event) => updateCloseLine(item.id, { loss: event.target.value })} />
                        <p className="mt-1 text-xs text-slate-500">Sólo lo que no se puede aprovechar.</p>
                      </div>
                      {reusableProduct && reusableQuantity > 0 && <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 lg:col-span-2">
                        <label className="label text-blue-950" htmlFor={`reuse-product-${item.id}`}>¿En qué producto se convierte?</label>
                        <div className="flex flex-col gap-2 sm:flex-row"><select id={`reuse-product-${item.id}`} className="field bg-white" value={line?.reuseProductId ?? ''} onChange={(event) => updateCloseLine(item.id, { reuseProductId: event.target.value })}><option value="">Elegir producto</option>{reuseTargets.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select>{can('products.create') && <button type="button" className="btn-secondary shrink-0" onClick={() => setReuseCreator(reuseCreator?.itemId === item.id ? null : { itemId: item.id, name: '' })}><Plus size={16}/>{reuseCreator?.itemId === item.id ? 'Cancelar' : 'Crear nuevo'}</button>}</div>
                        <p className="mt-2 text-xs text-blue-800">Se sumará como stock de ese producto. Debe usar la misma unidad.</p>
                        {reuseCreator?.itemId === item.id && <div className="mt-3 rounded-lg border border-blue-200 bg-white p-3"><label className="label" htmlFor={`new-reuse-product-${item.id}`}>Nombre del producto reutilizado</label><div className="flex flex-col gap-2 sm:flex-row"><input id={`new-reuse-product-${item.id}`} className="field" value={reuseCreator.name} onChange={(event) => setReuseCreator({ itemId: item.id, name: event.target.value })} placeholder="Ej.: Picadillo de pollo" autoFocus/><button type="button" className="btn-primary shrink-0" disabled={reuseCreating || !reuseCreator.name.trim()} onClick={() => createReuseProduct(item)}>{reuseCreating ? 'Creando…' : 'Crear y elegir'}</button></div><p className="mt-2 text-xs text-slate-500">La unidad y categoría se copiarán de {item.product_name}.</p></div>}
                      </div>}
                      <div>
                        <label className="label" htmlFor={`reason-${item.id}`}>¿Por qué se descartó? {loss > 0 && <span className="text-red-600">(obligatorio)</span>}</label>
                        <select id={`reason-${item.id}`} className="field" value={line?.reason ?? ''} disabled={loss <= 0} onChange={(event) => updateCloseLine(item.id, { reason: event.target.value })}><option value="">Elegir motivo</option>{lossReasons.map((reason) => <option key={reason.id} value={reason.name}>{reason.name}</option>)}</select>
                      </div>
                      {item.output_name && <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 lg:col-span-3"><label className="label text-blue-950" htmlFor={`output-${item.id}`}>¿Cuánto obtuviste de {item.output_name}?</label><div className="mt-1 flex max-w-xs items-center gap-2"><input id={`output-${item.id}`} className="field bg-white text-lg font-bold" type="number" min="0" step="any" value={line?.actualOutput ?? ''} onChange={(event) => updateCloseLine(item.id, { actualOutput: event.target.value })} placeholder="0"/><strong className="text-blue-900">{item.output_unit}</strong></div>{line?.actualOutput !== '' && <p className="mt-2 text-sm font-bold text-blue-950">Resultado: {formatAmount(line.actualOutput, item.output_unit)}</p>}{item.expected_output_quantity && <p className="mt-2 text-xs text-blue-800">Como referencia, se esperaban cerca de {formatAmount(item.expected_output_quantity, item.output_unit)}. Cargá lo que obtuviste realmente.</p>}</div>}
                      {item.output_name && line?.actualOutput !== '' && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-900 lg:col-span-3">Se descontarán {formatQty(Math.max(consumed, 0))} {item.unit} de {item.product_name} y se agregarán {formatAmount(line.actualOutput, item.output_unit)} de {item.output_name}.</div>}
                      <div className={`grid gap-2 rounded-lg bg-slate-50 p-3 text-sm lg:col-span-3 ${reusableProduct ? 'sm:grid-cols-5' : 'sm:grid-cols-4'}`}>
                        <div><p className="text-xs text-slate-500">Se usó</p><p className="font-bold text-blue-700">{formatQty(Math.max(consumed, 0))} {item.unit}</p></div>
                        <div><p className="text-xs text-slate-500">Vuelve como {item.product_name}</p><p className="font-bold text-emerald-700">{formatQty(returned)} {item.unit}</p></div>
                        {reusableProduct && <div><p className="text-xs text-slate-500">Va a reutilización</p><p className="font-bold text-blue-700">{formatQty(reusableQuantity)} {item.unit}</p></div>}
                        <div><p className="text-xs text-slate-500">Se descarta</p><p className="font-bold text-red-700">{formatQty(loss)} {item.unit}</p></div>
                        <div><p className="text-xs text-slate-500">Quedará en stock</p><p className="font-bold">{formatQty(projected)} {item.unit}</p></div>
                      </div>
                      {reusableQuantity > 0 && reuseTarget && <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950 lg:col-span-3"><strong>{formatQty(reusableQuantity)} {item.unit} se suman al stock de {reuseTarget.name}.</strong> No vuelven al stock de {item.product_name}.</div>}
                      {saleForms.length > 0 && stockDifference !== null && <div className={`rounded-lg border p-3 text-sm font-semibold lg:col-span-3 ${Math.abs(stockDifference) < 0.000001 ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>{Math.abs(stockDifference) < 0.000001 ? 'Perfecto: lo vendido y lo que quedó coinciden.' : stockDifference < 0 ? `Hay un faltante de ${formatAmount(Math.abs(stockDifference), item.unit)}.` : `Hay ${formatAmount(stockDifference, item.unit)} más de lo esperado.`}</div>}
                      <div className="lg:col-span-3"><label className="label" htmlFor={`close-note-${item.id}`}>¿Querés aclarar algo? <span className="font-normal text-slate-400">(opcional)</span></label><input id={`close-note-${item.id}`} className="field" value={line?.observation ?? ''} onChange={(event) => updateCloseLine(item.id, { observation: event.target.value })} /></div>
                      {closeLineIssue(line, item) && <p role="alert" className="lg:col-span-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">{closeLineIssue(line, item)}</p>}
                    </div>
                  </section>
                )
              })}
              <div><label className="label" htmlFor="close-observation">Observación general <span className="font-normal text-slate-400">(opcional)</span></label><textarea id="close-observation" className="field min-h-20 py-2" value={observation} onChange={(event) => setObservation(event.target.value)} /></div>
              <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><TriangleAlert className="mt-0.5 shrink-0" size={17} /><p>Al guardar se actualizará el stock y esta producción no podrá volver a editarse.</p></div>
              </> : <div><h4 className="text-xl font-bold">Revisá el resultado</h4><p className="mt-1 text-sm text-slate-500">La cuenta tiene que explicar todo lo que salió.</p><div className="mt-4 space-y-3">{closingItems.map((item) => {
                const line = closeLines.find((draft) => draft.shiftItemId === item.id)!
                const remaining = Number(line.remaining)
                const reusableQuantity = Number(line.reusable || 0)
                const loss = Number(line.loss || 0)
                const used = Number(item.dispatched_quantity) - remaining
                const returned = remaining - reusableQuantity - loss
                const reuseTarget = products.find((product) => product.id === line.reuseProductId)
                const saleForms = presentations.filter((form) => form.product_id === item.product_id && form.active && form.use_for_sale)
                const soldTotal = saleForms.reduce((total, form) => total + Number(line.sales[form.id] || 0) * Number(form.conversion_factor), 0)
                const consumptionTotals = saleConsumptionTotals(item, line)
                if (item.automatic_control) {
                  const totalUsed = Number(line.used || 0) + soldTotal
                  return <div key={item.id} className="rounded-xl border border-blue-200 bg-blue-50 p-4"><p className="font-bold text-blue-950">{item.product_name}</p><p className="mt-2 text-sm">Se descontarán <strong>{formatAmount(totalUsed, item.unit)}</strong> del stock.</p>{saleForms.filter((form) => Number(line.sales[form.id] || 0) > 0).map((form) => <p key={form.id} className="mt-1 text-xs text-blue-800">{formatQty(line.sales[form.id])} × {form.name} = {formatAmount(Number(line.sales[form.id]) * Number(form.conversion_factor), item.unit)}</p>)}</div>
                }
                const expectedRemaining = Number(item.dispatched_quantity) - soldTotal
                const difference = remaining - expectedRemaining
                return <div key={item.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4"><p className="font-bold">{item.product_name}</p>{saleForms.length > 0 && <div className="mt-2 text-sm"><p>Ventas cargadas: <strong>{formatAmount(soldTotal, item.unit)}</strong>.</p><ul className="mt-1 text-xs text-slate-600">{saleForms.filter((form) => Number(line.sales[form.id] || 0) > 0).map((form) => <li key={form.id}>{formatQty(line.sales[form.id])} × {form.name} = {formatAmount(Number(line.sales[form.id]) * Number(form.conversion_factor), item.unit)}</li>)}</ul><p className={`mt-2 font-semibold ${Math.abs(difference) < 0.000001 ? 'text-emerald-700' : 'text-amber-700'}`}>{Math.abs(difference) < 0.000001 ? 'El sobrante real coincide con las ventas.' : `Diferencia: ${difference < 0 ? '-' : '+'}${formatAmount(Math.abs(difference), item.unit)}.`}</p></div>}{Object.keys(consumptionTotals).length > 0 && <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><strong>También se descontará:</strong>{Object.entries(consumptionTotals).map(([productId, quantity]) => <p key={productId}>{formatQty(quantity)} {products.find((candidate) => candidate.id === productId)?.name ?? 'producto'}</p>)}</div>}<p className="mt-2 text-sm">De {formatQty(item.dispatched_quantity)} {item.unit}: se usaron {formatQty(used)}, vuelven como {item.product_name} {formatQty(returned)}, van a reutilización {formatQty(reusableQuantity)} y se descartan {formatQty(loss)}.</p>{reusableQuantity > 0 && reuseTarget && <p className="mt-2 text-sm font-bold text-blue-700">Se suman al stock de: {reuseTarget.name}.</p>}{item.output_name && <p className="mt-2 text-sm font-bold text-blue-700">Se obtuvieron {formatAmount(line.actualOutput, item.output_unit)} de {item.output_name}.</p>}<p className="mt-2 text-sm font-semibold text-emerald-700"><CheckCircle2 className="mr-1 inline" size={16}/>No queda ninguna cantidad sin explicar.</p></div>
              })}</div></div>}
              {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            </div>
            <div className="flex justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-4 sm:px-6"><button className="btn-secondary" onClick={() => closeStep === 1 ? setClosing(null) : setCloseStep(1)}>{closeStep === 1 ? 'Cancelar' : 'Atrás'}</button>{closeStep === 1 ? <button key="review-close" className="btn-primary" disabled={closeInvalid} onClick={() => setCloseStep(2)}>Revisar resultado <ArrowRight size={16}/></button> : <button key="confirm-close" className="btn-primary" disabled={busy} onClick={submitClosing}>{busy ? 'Cerrando…' : closingItems.length === 1 ? 'Cerrar producto' : 'Cerrar productos'}</button>}</div>
          </div>
        </div>
      )}
    </div>
  )
}
