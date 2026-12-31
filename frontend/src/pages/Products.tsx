import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, Check, CheckCircle2, EyeOff, Pencil, Plus, Recycle, RotateCcw, Trash2, TriangleAlert, X } from 'lucide-react'
import { Empty } from '../components/Empty'
import { api, formatQty, idempotencyKey } from '../lib/api'
import type { Category, Presentation, Product, Unit } from '../types'

type PresentationDraft = {
  id: string
  name: string
  code: string
  conversionFactor: string
  useForEntry: boolean
  useForConsumption: boolean
  useForSale: boolean
  variableQuantity: boolean
}

type TransformationDraft = {
  id: string
  name: string
  outputName: string
  outputUnitId: string
  expectedOutputQuantity: string
  requiresActualQuantity: boolean
  outputSalesForms: OutputSaleDraft[]
}

type OutputSaleDraft = { id: string; name: string; conversionFactor: string; unitId: string }

type StockControl = 'units' | 'weight' | 'volume' | 'other'
type ControlFrequency = 'MANUAL' | 'SHIFT' | 'WEEKLY'

const newPresentation = (changes: Partial<PresentationDraft> = {}): PresentationDraft => ({
  id: idempotencyKey(),
  name: '',
  code: '',
  conversionFactor: '',
  useForEntry: true,
  useForConsumption: false,
  useForSale: false,
  variableQuantity: false,
  ...changes,
})

const newTransformation = (): TransformationDraft => ({
  id: idempotencyKey(),
  name: '',
  outputName: '',
  outputUnitId: '',
  expectedOutputQuantity: '',
  requiresActualQuantity: true,
  outputSalesForms: [],
})

const newOutputSale = (unitId = ''): OutputSaleDraft => ({ id: idempotencyKey(), name: '', conversionFactor: '', unitId })

const unitFamily = (unit?: Unit) => {
  const value = unit?.unit_type.toLocaleLowerCase('es') ?? ''
  if (['masa', 'peso', 'weight'].includes(value)) return 'weight'
  if (['volumen', 'volume'].includes(value)) return 'volume'
  return value
}

const unitScale = (unit?: Unit) => {
  const value = `${unit?.name ?? ''} ${unit?.abbreviation ?? ''}`.toLocaleLowerCase('es')
  if (/kilogramo|\bkg\b/.test(value)) return 1000
  if (/gramo|\bgr?\b/.test(value)) return 1
  if (/mililitro|\bml\b/.test(value)) return 1
  if (/litro|\bl\b/.test(value)) return 1000
  return null
}

const compatibleUnits = (base: Unit | undefined, units: Unit[]) => units.filter((unit) => {
  if (!unit.active || !base) return false
  if (unit.id === base.id) return true
  return unitFamily(unit) === unitFamily(base) && unitScale(unit) !== null && unitScale(base) !== null
})

const convertedFactor = (value: string, source: Unit | undefined, target: Unit | undefined) => {
  if (!source || !target || source.id === target.id) return value
  const sourceScale = unitScale(source)
  const targetScale = unitScale(target)
  if (sourceScale === null || targetScale === null) return value
  return (Number(value) * sourceScale / targetScale).toFixed(12).replace(/\.?0+$/, '')
}

const productFrequency = (product: Product): ControlFrequency => product.control_frequency ?? (product.auto_add_to_shift ? 'SHIFT' : 'MANUAL')

export function Products() {
  const [products, setProducts] = useState<Product[]>([])
  const [units, setUnits] = useState<Unit[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [step, setStep] = useState(1)
  const [stockControl, setStockControl] = useState<StockControl | ''>('')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [minimum, setMinimum] = useState('')
  const [description, setDescription] = useState('')
  const [selectedUnitId, setSelectedUnitId] = useState('')
  const [drafts, setDrafts] = useState<PresentationDraft[]>([])
  const [transformations, setTransformations] = useState<TransformationDraft[]>([])
  const [directSales, setDirectSales] = useState<OutputSaleDraft[]>([])
  const [allowReturn, setAllowReturn] = useState(true)
  const [allowReusable, setAllowReusable] = useState(false)
  const [reuseProductName, setReuseProductName] = useState('')
  const [allowLoss, setAllowLoss] = useState(true)
  const [controlFrequency, setControlFrequency] = useState<ControlFrequency>('MANUAL')
  const [presentationProduct, setPresentationProduct] = useState<Product | null>(null)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [productToRemove, setProductToRemove] = useState<Product | null>(null)
  const [showRemoved, setShowRemoved] = useState(false)
  const [message, setMessage] = useState('')

  const load = () =>
    Promise.all([
      api<Product[]>('/products?include_inactive=true'),
      api<Unit[]>('/units'),
      api<Category[]>('/categories'),
    ]).then(([productList, unitList, categoryList]) => {
      setProducts(productList)
      setUnits(unitList)
      setCategories(categoryList)
    })

  useEffect(() => {
    load()
  }, [])

  const selectedUnit = units.find((unit) => unit.id === selectedUnitId)
  const removedCount = products.filter((product) => !product.active).length
  const visibleProducts = showRemoved ? products : products.filter((product) => product.active)

  function automaticCode(value: string) {
    const base = value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 50)
    if (!base) return ''
    const used = new Set(products.map((product) => product.internal_code.toUpperCase()))
    if (!used.has(base)) return base
    let suffix = 2
    while (used.has(`${base.slice(0, 46)}-${suffix}`)) suffix += 1
    return `${base.slice(0, 46)}-${suffix}`
  }

  function openCreate() {
    setError('')
    setMessage('')
    setStep(1)
    setStockControl('')
    setName('')
    setCode('')
    setCategoryId('')
    setMinimum('')
    setDescription('')
    setSelectedUnitId('')
    setDrafts([])
    setTransformations([])
    setDirectSales([])
    setAllowReturn(true)
    setAllowReusable(false)
    setReuseProductName('')
    setAllowLoss(true)
    setControlFrequency('MANUAL')
    setOpen(true)
  }

  function chooseStockControl(value: StockControl) {
    setStockControl(value)
    setError('')
    setDrafts([])
    setTransformations([])
    setDirectSales([])
    const preferred = value === 'units'
      ? units.find((unit) => unit.name.toLocaleLowerCase('es') === 'unidad')
      : value === 'weight'
        ? units.find((unit) => unit.name.toLocaleLowerCase('es') === 'kilogramo' || unit.abbreviation.toLocaleLowerCase('es') === 'kg')
        : value === 'volume'
          ? units.find((unit) => unit.name.toLocaleLowerCase('es') === 'litro' || unit.abbreviation.toLocaleLowerCase('es') === 'l')
          : undefined
    setSelectedUnitId(preferred?.id ?? '')
  }

  function nextStep() {
    setError('')
    if (step === 1 && (!stockControl || !name.trim() || !code.trim() || !selectedUnitId)) {
      setError('Completá el nombre y cómo querés controlar el stock.')
      return
    }
    if (step === 2) {
      const invalid = drafts.some((draft) => !draft.name.trim() || !draft.conversionFactor || (!draft.useForEntry && !draft.useForConsumption && !draft.useForSale))
      if (invalid) {
        setError('Completá el nombre, la equivalencia y para qué se usa cada forma.')
        return
      }
      const normalized = drafts.map((draft) => draft.name.trim().toLocaleLowerCase('es'))
      if (new Set(normalized).size !== normalized.length) {
        setError('No podés repetir el nombre de una forma.')
        return
      }
    }
    if (step === 3) {
      const invalid = transformations.some((draft) => !draft.name.trim() || !draft.outputName.trim() || !draft.outputUnitId)
      if (invalid) {
        setError('Completá el nombre de la transformación y el producto que se obtiene.')
        return
      }
      const transformationNames = transformations.map((draft) => draft.name.trim().toLocaleLowerCase('es'))
      if (new Set(transformationNames).size !== transformationNames.length) {
        setError('No podés repetir el nombre de una transformación.')
        return
      }
    }
    if (step === 4) {
      const invalid = transformations.some((draft) => draft.outputSalesForms.some((form) => !form.name.trim() || !form.conversionFactor || !form.unitId))
      if (invalid) {
        setError('Completá las formas de venta o quitá las que estén vacías.')
        return
      }
      const repeatedOutputForm = transformations.some((draft) => {
        const names = draft.outputSalesForms.map((form) => form.name.trim().toLocaleLowerCase('es'))
        return new Set(names).size !== names.length
      })
      if (repeatedOutputForm) {
        setError('No podés repetir una forma de venta del producto resultante.')
        return
      }
      if (transformations.length === 0) {
        if (directSales.some((form) => !form.name.trim() || !form.conversionFactor || !form.unitId)) {
          setError('Completá las formas de venta o quitá las que estén vacías.')
          return
        }
        const directNames = directSales.map((form) => form.name.trim().toLocaleLowerCase('es'))
        if (new Set(directNames).size !== directNames.length) {
          setError('No podés repetir una forma de venta.')
          return
        }
      }
    }
    if (step === 5 && allowReusable && !reuseProductName.trim()) {
      setError('Indicá en qué producto se reutiliza lo que sobra.')
      return
    }
    setStep((current) => Math.min(6, current + 1))
  }

  function updateTransformation(id: string, changes: Partial<TransformationDraft>) {
    setTransformations((current) =>
      current.map((draft) => (draft.id === id ? { ...draft, ...changes } : draft)),
    )
  }

  function updateOutputSale(transformationId: string, formId: string, changes: Partial<OutputSaleDraft>) {
    setTransformations((current) => current.map((draft) => draft.id === transformationId
      ? { ...draft, outputSalesForms: draft.outputSalesForms.map((form) => form.id === formId ? { ...form, ...changes } : form) }
      : draft))
  }

  function updateDraft(id: string, changes: Partial<PresentationDraft>) {
    setDrafts((current) =>
      current.map((draft) => (draft.id === id ? { ...draft, ...changes } : draft)),
    )
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')

    const normalizedNames = [...drafts.map((draft) => draft.name.trim().toLocaleLowerCase('es')), ...directSales.map((form) => form.name.trim().toLocaleLowerCase('es'))]
    if (new Set(normalizedNames).size !== normalizedNames.length) {
      setError('No podés repetir el nombre de una presentación.')
      return
    }
    const normalizedTransformations = transformations.map((draft) => draft.name.trim().toLocaleLowerCase('es'))
    if (new Set(normalizedTransformations).size !== normalizedTransformations.length) {
      setError('No podés repetir el nombre de una transformación.')
      return
    }

    setBusy(true)
    try {
      await api('/products', {
        method: 'POST',
        body: JSON.stringify({
          internal_code: code,
          name,
          description: description || null,
          category_id: categoryId || null,
          base_unit_id: selectedUnitId,
          minimum_stock: minimum || null,
          allow_return_to_stock: allowReturn,
          allow_reusable: allowReusable,
          reuse_product_name: allowReusable && reuseProductName.trim() ? reuseProductName.trim() : null,
          allow_loss: allowLoss,
          control_frequency: controlFrequency,
          presentations: [...drafts.map((draft) => ({
            name: draft.name.trim(),
            code: draft.code.trim() || null,
            conversion_factor: draft.conversionFactor,
            use_for_entry: draft.useForEntry,
            use_for_consumption: draft.useForConsumption,
            use_for_sale: draft.useForSale,
            variable_quantity: draft.variableQuantity,
          })), ...directSales.map((form) => ({
            name: form.name.trim(),
            code: null,
            conversion_factor: convertedFactor(form.conversionFactor, units.find((unit) => unit.id === form.unitId), selectedUnit),
            use_for_entry: false,
            use_for_consumption: false,
            use_for_sale: true,
            variable_quantity: false,
          }))],
          transformations: transformations.map((draft) => ({
            name: draft.name.trim(),
            output_name: draft.outputName.trim(),
            output_unit_id: draft.outputUnitId,
            expected_output_quantity: draft.expectedOutputQuantity || null,
            requires_actual_quantity: draft.requiresActualQuantity,
            output_sales_forms: draft.outputSalesForms.map((form) => ({
              name: form.name.trim(),
              conversion_factor: convertedFactor(form.conversionFactor, units.find((unit) => unit.id === form.unitId), units.find((unit) => unit.id === draft.outputUnitId)),
            })),
          })),
        }),
      })
      setOpen(false)
      await load()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo crear el producto')
    } finally {
      setBusy(false)
    }
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editingProduct) return
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      await api(`/products/${editingProduct.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          internal_code: String(form.get('internal_code') ?? '').trim(),
          name: String(form.get('name') ?? '').trim(),
          description: String(form.get('description') ?? '').trim() || null,
          category_id: form.get('category_id') || null,
          minimum_stock: form.get('minimum_stock') || null,
          allow_return_to_stock: form.has('allow_return_to_stock'),
          allow_reusable: form.has('allow_reusable'),
          allow_loss: form.has('allow_loss'),
          control_frequency: form.get('control_frequency'),
        }),
      })
      setEditingProduct(null)
      await load()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo guardar el producto')
    } finally {
      setBusy(false)
    }
  }

  async function removeProduct() {
    if (!productToRemove) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const removed = await api<Product>(`/products/${productToRemove.id}`, { method: 'DELETE' })
      setProducts((current) => current.map((product) => product.id === removed.id ? removed : product))
      setShowRemoved(false)
      setProductToRemove(null)
      setMessage(`${removed.name} se quitó correctamente.`)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo quitar el producto')
    } finally {
      setBusy(false)
    }
  }

  async function restoreProduct(product: Product) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const restored = await api<Product>(`/products/${product.id}`, {
        method: 'PUT',
        body: JSON.stringify({ active: true }),
      })
      setProducts((current) => current.map((item) => item.id === restored.id ? restored : item))
      setMessage(`${restored.name} volvió a estar disponible.`)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo recuperar el producto')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-slate-500">Catálogo operativo</p>
          <h2 className="mt-1 text-2xl font-bold">Productos</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {removedCount > 0 && <button className="btn-secondary" onClick={() => setShowRemoved((value) => !value)}><EyeOff size={16}/>{showRemoved ? 'Ocultar quitados' : `Ver quitados (${removedCount})`}</button>}
          <button className="btn-primary" onClick={openCreate}>
            <Plus size={17} /> Nuevo producto
          </button>
        </div>
      </div>

      {error && !open && !editingProduct && !productToRemove && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {message && !open && !editingProduct && !productToRemove && <p role="status" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800"><CheckCircle2 size={18}/>{message}</p>}

      <div className="table-wrap hidden md:block">
        {visibleProducts.length ? (
          <table className="data-table">
            <thead>
              <tr>
                <th>Código</th><th>Producto</th><th>Categoría</th><th>Unidad base</th>
                <th>Stock mínimo</th><th>Estado</th><th><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {visibleProducts.map((product) => (
                <tr key={product.id} className={!product.active ? 'opacity-60' : ''}>
                  <td className="font-mono text-xs">{product.internal_code}</td>
                  <td>
                    <strong>{product.name}</strong>{productFrequency(product) !== 'MANUAL' && <span aria-hidden="true" className="ml-2 rounded bg-blue-100 px-2 py-1 text-[10px] font-bold uppercase text-blue-800">{productFrequency(product) === 'SHIFT' ? 'Por turno' : 'Semanal'}</span>}
                    {product.description && <p className="text-xs text-slate-500">{product.description}</p>}
                  </td>
                  <td>{categories.find((category) => category.id === product.category_id)?.name ?? '—'}</td>
                  <td>{units.find((unit) => unit.id === product.base_unit_id)?.name ?? '—'}</td>
                  <td>{product.minimum_stock != null ? formatQty(product.minimum_stock) : '—'}</td>
                  <td>{product.active ? 'Activo' : 'Inactivo'}</td>
                  <td>
                    <div className="flex justify-end gap-1.5">
                      {product.active ? <>
                        <button className="btn-secondary min-h-8 px-3 py-1" onClick={() => setPresentationProduct(product)}>Formas</button>
                        <button className="btn-secondary min-h-8 px-3 py-1" onClick={() => { setError(''); setEditingProduct(product) }}><Pencil size={14}/> Editar</button>
                        <button aria-label={`Quitar ${product.name}`} title="Quitar producto" className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700" onClick={() => { setError(''); setProductToRemove(product) }}><Trash2 size={16}/></button>
                      </> : <button className="btn-secondary min-h-8 px-3 py-1" disabled={busy} onClick={() => restoreProduct(product)}><RotateCcw size={14}/> Recuperar</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty title="Todavía no hay productos" description="Creá el primer producto para comenzar a operar." />
        )}
      </div>

      <div className="space-y-3 md:hidden">
        {visibleProducts.length ? visibleProducts.map((product) => (
          <article key={product.id} className={`panel p-4 ${!product.active ? 'opacity-70' : ''}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-500">{product.internal_code}</p>
                <h3 className="mt-1 truncate font-bold">{product.name}</h3>{productFrequency(product) !== 'MANUAL' && <span className="mt-2 inline-block rounded bg-blue-100 px-2 py-1 text-[10px] font-bold uppercase text-blue-800">{productFrequency(product) === 'SHIFT' ? 'Por turno' : 'Semanal'}</span>}
                <p className="mt-1 text-xs text-slate-500">{categories.find((category) => category.id === product.category_id)?.name ?? 'Sin categoría'} · {units.find((unit) => unit.id === product.base_unit_id)?.name ?? 'Sin unidad'}</p>
              </div>
              <span className={`shrink-0 rounded-md px-2 py-1 text-xs font-bold ${product.active ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{product.active ? 'Activo' : 'Inactivo'}</span>
            </div>
            {product.active ? <div className="mt-3 grid grid-cols-2 gap-2"><button className="btn-secondary justify-center" onClick={() => setPresentationProduct(product)}>Ver formas</button><button className="btn-secondary justify-center" onClick={() => { setError(''); setEditingProduct(product) }}><Pencil size={15}/> Editar</button><button className="col-span-2 min-h-10 rounded-lg text-sm font-bold text-red-700 hover:bg-red-50" onClick={() => { setError(''); setProductToRemove(product) }}><Trash2 className="mr-2 inline" size={15}/>Quitar producto</button></div> : <button className="btn-secondary mt-3 w-full justify-center" disabled={busy} onClick={() => restoreProduct(product)}><RotateCcw size={15}/> Recuperar producto</button>}
          </article>
        )) : <Empty title={showRemoved ? 'No hay productos quitados' : 'Todavía no hay productos'} description={showRemoved ? 'Los productos que quites aparecerán acá.' : 'Creá el primer producto para comenzar a operar.'} />}
      </div>

      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-900/40 p-3 sm:p-6">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-product-title"
            className="panel my-auto w-full max-w-4xl overflow-hidden"
          >
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4 sm:px-6">
              <div>
                <h3 id="new-product-title" className="text-lg font-bold">Nuevo producto</h3>
                <p className="mt-1 text-sm text-slate-500">Paso {step} de 6 · {['Datos básicos', 'Qué recibís', 'Qué preparás', 'Cómo lo vendés', 'Qué pasa si sobra', 'Resumen'][step - 1]}</p>
              </div>
              <button type="button" aria-label="Cerrar" onClick={() => setOpen(false)} className="p-2">
                <X size={20} />
              </button>
            </div>

            <div className="h-1 bg-slate-100"><div className="h-full bg-emerald-600 transition-all" style={{ width: `${step * 100 / 6}%` }} /></div>

            <form onSubmit={submit}>
              <div className="max-h-[70vh] min-h-[430px] overflow-y-auto px-5 py-5 sm:px-6">
                {step === 1 && <section>
                  <h4 className="text-xl font-bold">Primero, identificá el producto</h4>
                  <p className="mt-1 text-sm text-slate-500">Completá sus datos y elegí cómo querés controlar la cantidad disponible.</p>
                  <div className="mt-5 grid gap-4 sm:grid-cols-2">
                    <div><label className="label" htmlFor="new-name">Nombre del producto</label><input id="new-name" className="field" value={name} onChange={(event) => { const value = event.target.value; setName(value); setCode(automaticCode(value)) }} placeholder="Ej.: Pollo" autoFocus/></div>
                    <div className="flex items-end"><div className="w-full rounded-lg border border-slate-200 bg-slate-50 px-4 py-3"><p className="text-sm font-semibold text-slate-700">Código automático</p><p className="mt-1 text-xs text-slate-500">La app lo genera sola a partir del nombre.</p></div></div>
                    <div><label className="label" htmlFor="new-category">Categoría</label><select id="new-category" className="field" value={categoryId} onChange={(event) => setCategoryId(event.target.value)}><option value="">Sin categoría</option>{categories.filter((category) => category.active).map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select></div>
                  </div>
                  <fieldset className="mt-6">
                    <legend className="font-bold">¿Cómo querés controlar el stock?</legend>
                    <p className="mt-1 text-sm text-slate-500">Elegí cómo vas a contar o medir lo que queda.</p>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {([
                        ['units', 'Por unidades', 'Pollos, panes, botellas o descartables'],
                        ['weight', 'Por peso', 'Kilogramos para carnes, fiambres o verduras'],
                        ['volume', 'Por volumen', 'Litros para aceite, bebidas o líquidos'],
                        ['other', 'Con otra medida', 'Bolsitas, cajitas u otra unidad creada por vos'],
                      ] as const).map(([value, title, detail]) => <label key={value} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${stockControl === value ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200 bg-white'}`}><input className="mt-1" type="radio" name="stock-control" value={value} checked={stockControl === value} onChange={() => chooseStockControl(value)}/><span><strong className="block text-sm">{title}</strong><span className="mt-0.5 block text-xs text-slate-500">{detail}</span></span></label>)}
                    </div>
                  </fieldset>
                  {stockControl && <div className="mt-4 max-w-md"><label className="label" htmlFor="new-unit">Unidad oficial del stock</label><select id="new-unit" className="field" value={selectedUnitId} disabled={stockControl !== 'other'} onChange={(event) => setSelectedUnitId(event.target.value)}><option value="">Elegir unidad</option>{units.filter((unit) => unit.active).map((unit) => <option value={unit.id} key={unit.id}>{unit.name} ({unit.abbreviation})</option>)}</select>{stockControl !== 'other' && selectedUnit && <p className="mt-1.5 text-xs font-semibold text-emerald-700">El stock se mostrará en {selectedUnit.name} ({selectedUnit.abbreviation}).</p>}</div>}
                  <details className="mt-5 rounded-lg border border-slate-200 p-3"><summary className="cursor-pointer text-sm font-bold">Stock mínimo y nota <span className="font-normal text-slate-400">(opcionales)</span></summary><div className="mt-3 grid gap-3 sm:grid-cols-2"><div><label className="label" htmlFor="new-minimum">Avisarme cuando queden</label><input id="new-minimum" className="field" type="number" min="0" step="any" value={minimum} onChange={(event) => setMinimum(event.target.value)} placeholder="Opcional"/></div><div><label className="label" htmlFor="new-description">Nota</label><textarea id="new-description" className="field min-h-16 py-2" value={description} onChange={(event) => setDescription(event.target.value)}/></div></div></details>
                </section>}

                {step === 2 && <section>
                  <h4 className="text-xl font-bold">¿Qué recibís?</h4>
                  <p className="mt-1 text-sm text-slate-500">Elegí cómo llega {name || 'este producto'} al depósito.</p>
                  <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"><Check className="mr-2 inline" size={17}/>Carga directa: <strong>1 {selectedUnit?.name ?? 'unidad'}</strong></div>
                  <button type="button" className="btn-secondary mt-4 w-full justify-center" onClick={() => setDrafts((items) => [...items, newPresentation({ useForEntry: true, useForConsumption: true, useForSale: false })])}><Plus size={16}/>Agregar otra forma de llegada</button>
                  {drafts.length === 0 ? <div className="mt-5 rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">Si llega de forma individual, no hace falta agregar nada.</div> : <div className="mt-4 space-y-3">{drafts.map((draft, index) => <div key={draft.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4"><div className="grid items-end gap-3 sm:grid-cols-[1fr_160px_40px]"><div><label className="label" htmlFor={`presentation-name-${draft.id}`}>¿Cómo llega?</label><input id={`presentation-name-${draft.id}`} className="field bg-white" value={draft.name} onChange={(event) => updateDraft(draft.id, { name: event.target.value })} placeholder="Ej.: Cajón, bolsa o bidón"/></div><div><label className="label" htmlFor={`presentation-factor-${draft.id}`}>¿Cuánto contiene?</label><div className="flex items-center gap-2"><input id={`presentation-factor-${draft.id}`} className="field bg-white" type="number" min="0.000001" step="any" value={draft.conversionFactor} onChange={(event) => updateDraft(draft.id, { conversionFactor: event.target.value })} placeholder="9"/><span className="text-xs text-slate-500">{selectedUnit?.abbreviation}</span></div></div><button type="button" aria-label={`Quitar forma ${index + 1}`} className="grid h-10 w-10 place-items-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700" onClick={() => setDrafts((items) => items.filter((item) => item.id !== draft.id))}><Trash2 size={17}/></button></div><div className="mt-3 flex flex-wrap gap-3"><p className="text-xs text-slate-500">También podrás elegir esta forma cuando envíes mercadería a cocina.</p><label className="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={draft.variableQuantity} onChange={(event) => updateDraft(draft.id, { variableQuantity: event.target.checked })}/>La cantidad real puede cambiar</label></div>{draft.name && draft.conversionFactor && <p className="mt-3 rounded-lg bg-white px-3 py-2 text-sm font-semibold">1 {draft.name} equivale a {formatQty(draft.conversionFactor)} {selectedUnit?.name}</p>}</div>)}</div>}
                </section>}

                {step === 3 && <section>
                  <h4 className="text-xl font-bold">¿Qué hacés con lo que recibís?</h4>
                  <p className="mt-1 text-sm text-slate-500">Elegí la opción que describe lo que pasa en tu cocina.</p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2"><button type="button" onClick={() => setTransformations([])} className={`rounded-xl border p-5 text-left ${transformations.length === 0 ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200'}`}><strong className="block">Lo uso o vendo tal como llega</strong><span className="mt-1 block text-sm text-slate-500">Por ejemplo, gaseosas, descartables o pan.</span></button><button type="button" onClick={() => { setDirectSales([]); if (transformations.length === 0) setTransformations([newTransformation()]) }} className={`rounded-xl border p-5 text-left ${transformations.length > 0 ? 'border-blue-500 bg-blue-50' : 'border-slate-200'}`}><strong className="block">Lo cocino o preparo</strong><span className="mt-1 block text-sm text-slate-500">Por ejemplo, pollo asado o matambre cocido.</span></button></div>
                  {transformations.length > 0 && <div className="mt-4 space-y-3">
                    {transformations.map((draft, index) => {
                      return <div key={draft.id} className="rounded-xl border border-blue-200 bg-blue-50/40 p-4">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div><label className="label" htmlFor={`transformation-name-${draft.id}`}>¿Qué preparación hacés?</label><input id={`transformation-name-${draft.id}`} className="field bg-white" value={draft.name} onChange={(event) => updateTransformation(draft.id, { name: event.target.value })} placeholder="Ej.: Hervir y desgrasar"/></div>
                          <div><label className="label" htmlFor={`transformation-output-${draft.id}`}>¿Qué obtenés?</label><input id={`transformation-output-${draft.id}`} className="field bg-white" value={draft.outputName} onChange={(event) => updateTransformation(draft.id, { outputName: event.target.value })} placeholder="Ej.: Matambre cocido"/></div>
                          <div><label className="label" htmlFor={`transformation-unit-${draft.id}`}>¿Cómo vas a contar lo obtenido?</label><select id={`transformation-unit-${draft.id}`} className="field bg-white" value={draft.outputUnitId} onChange={(event) => updateTransformation(draft.id, { outputUnitId: event.target.value })}><option value="">Elegir unidad</option>{units.filter((unit) => unit.active).map((unit) => <option key={unit.id} value={unit.id}>{unit.name} ({unit.abbreviation})</option>)}</select></div>
                          <div><label className="label" htmlFor={`transformation-expected-${draft.id}`}>¿Cuánto suele salir? <span className="font-normal text-slate-400">(opcional)</span></label><input id={`transformation-expected-${draft.id}`} className="field bg-white" type="number" min="0.000001" step="any" value={draft.expectedOutputQuantity} onChange={(event) => updateTransformation(draft.id, { expectedOutputQuantity: event.target.value })} placeholder="Ej.: 23"/><p className="mt-1 text-xs text-slate-500">Es solo una referencia. Al cerrar cargarás el resultado real.</p></div>
                          <div className="sm:col-span-2"><p className="rounded-lg border border-blue-200 bg-white p-3 text-sm text-blue-900"><strong>Al cerrar la producción vas a cargar:</strong> cuánto quedó sin usar del producto original, cuánto obtuviste preparado y qué parte se reutilizó o se descartó.</p></div>
                        </div>
                        {transformations.length > 1 && <button type="button" className="mt-3 text-xs font-bold text-red-700" onClick={() => setTransformations((items) => items.filter((item) => item.id !== draft.id))}>Quitar transformación {index + 1}</button>}
                      </div>
                    })}
                    <button type="button" className="btn-secondary" onClick={() => setTransformations((items) => [...items, newTransformation()])}><Plus size={16}/>Agregar otra transformación</button>
                  </div>}
                </section>}

                {step === 4 && <section>
                  <h4 className="text-xl font-bold">¿Cómo lo vendés?</h4>
                  <p className="mt-1 text-sm text-slate-500">Agregá las formas que realmente usás: entero, mitad, para 1, para 2, para 4, unidad o docena.</p>
                  {transformations.length === 0 ? <div className="mt-4 rounded-xl border border-violet-200 bg-violet-50 p-4"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h5 className="font-bold text-violet-950">Formas de usar {name || 'este producto'}</h5><p className="mt-1 text-xs text-violet-800">Cada opción descontará la cantidad indicada del stock.</p></div><button type="button" className="btn-secondary shrink-0" onClick={() => setDirectSales((items) => [...items, newOutputSale(selectedUnitId)])}><Plus size={16}/>Agregar opción</button></div>{directSales.length === 0 ? <p className="mt-3 rounded-lg bg-white p-3 text-sm text-slate-500">Se usará directamente en {selectedUnit?.name}.</p> : <div className="mt-3 space-y-3">{directSales.map((form, index) => { const saleUnit = units.find((unit) => unit.id === form.unitId); return <div key={form.id} className="grid items-end gap-3 rounded-lg bg-white p-3 sm:grid-cols-[1fr_140px_170px_40px]"><div><label className="label" htmlFor={`direct-sale-name-${form.id}`}>Nombre de la opción</label><input id={`direct-sale-name-${form.id}`} className="field" value={form.name} onChange={(event) => setDirectSales((items) => items.map((item) => item.id === form.id ? { ...item, name: event.target.value } : item))} placeholder="Ej.: Mitad"/></div><div><label className="label" htmlFor={`direct-sale-factor-${form.id}`}>Cantidad</label><input id={`direct-sale-factor-${form.id}`} className="field" type="number" min="0.000001" step="any" value={form.conversionFactor} onChange={(event) => setDirectSales((items) => items.map((item) => item.id === form.id ? { ...item, conversionFactor: event.target.value } : item))} placeholder="0,5"/></div><div><label className="label" htmlFor={`direct-sale-unit-${form.id}`}>Unidad</label><select id={`direct-sale-unit-${form.id}`} className="field" value={form.unitId} onChange={(event) => setDirectSales((items) => items.map((item) => item.id === form.id ? { ...item, unitId: event.target.value } : item))}>{compatibleUnits(selectedUnit, units).map((unit) => <option key={unit.id} value={unit.id}>{unit.name} ({unit.abbreviation})</option>)}</select>{form.conversionFactor && saleUnit && selectedUnit && saleUnit.id !== selectedUnit.id && <p className="mt-1 text-xs text-violet-700">Equivale a {formatQty(convertedFactor(form.conversionFactor, saleUnit, selectedUnit))} {selectedUnit.abbreviation}</p>}</div><button type="button" aria-label={`Quitar opción ${index + 1}`} className="grid h-10 w-10 place-items-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700" onClick={() => setDirectSales((items) => items.filter((item) => item.id !== form.id))}><Trash2 size={17}/></button></div>})}</div>}</div> : <div className="mt-4 space-y-4">{transformations.map((draft) => { const outputUnit = units.find((unit) => unit.id === draft.outputUnitId); return <div key={draft.id} className="rounded-xl border border-violet-200 bg-violet-50 p-4"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h5 className="font-bold text-violet-950">¿Cómo se usará {draft.outputName}?</h5><p className="mt-1 text-xs text-violet-800">Elegí la cantidad y la unidad de cada opción.</p></div><button type="button" className="btn-secondary shrink-0" onClick={() => updateTransformation(draft.id, { outputSalesForms: [...draft.outputSalesForms, newOutputSale(draft.outputUnitId)] })}><Plus size={16}/>Agregar opción</button></div>{draft.outputSalesForms.length === 0 ? <p className="mt-3 rounded-lg bg-white p-3 text-sm text-slate-500">Se usará directamente en {outputUnit?.name ?? 'su unidad base'}.</p> : <div className="mt-3 space-y-3">{draft.outputSalesForms.map((form, formIndex) => { const saleUnit = units.find((unit) => unit.id === form.unitId); return <div key={form.id} className="grid items-end gap-3 rounded-lg bg-white p-3 sm:grid-cols-[1fr_140px_170px_40px]"><div><label className="label" htmlFor={`output-sale-name-${form.id}`}>Nombre de la opción</label><input id={`output-sale-name-${form.id}`} className="field" value={form.name} onChange={(event) => updateOutputSale(draft.id, form.id, { name: event.target.value })} placeholder="Ej.: Matambre para 1"/></div><div><label className="label" htmlFor={`output-sale-factor-${form.id}`}>Cantidad</label><input id={`output-sale-factor-${form.id}`} className="field" type="number" min="0.000001" step="any" value={form.conversionFactor} onChange={(event) => updateOutputSale(draft.id, form.id, { conversionFactor: event.target.value })} placeholder="250"/></div><div><label className="label" htmlFor={`output-sale-unit-${form.id}`}>Unidad</label><select id={`output-sale-unit-${form.id}`} className="field" value={form.unitId} onChange={(event) => updateOutputSale(draft.id, form.id, { unitId: event.target.value })}>{compatibleUnits(outputUnit, units).map((unit) => <option key={unit.id} value={unit.id}>{unit.name} ({unit.abbreviation})</option>)}</select>{form.conversionFactor && saleUnit && outputUnit && saleUnit.id !== outputUnit.id && <p className="mt-1 text-xs text-violet-700">Equivale a {formatQty(convertedFactor(form.conversionFactor, saleUnit, outputUnit))} {outputUnit.abbreviation}</p>}</div><button type="button" aria-label={`Quitar opción ${formIndex + 1}`} className="grid h-10 w-10 place-items-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700" onClick={() => updateTransformation(draft.id, { outputSalesForms: draft.outputSalesForms.filter((item) => item.id !== form.id) })}><Trash2 size={17}/></button></div>})}</div>}</div>})}</div>}
                </section>}

                {step === 5 && <section>
                  <h4 className="text-xl font-bold">¿Qué pasa si sobra?</h4>
                  <p className="mt-1 text-sm text-slate-500">Elegí qué puede hacer la app con lo que queda después de vender o preparar.</p>
                  <div className="mt-5"><p className="font-bold">¿Cuándo querés controlar este producto?</p><div className="mt-3 grid gap-3 sm:grid-cols-3">{([
                    ['SHIFT', 'En cada turno', 'Gaseosas, empanadas u otros productos de uso diario.'],
                    ['WEEKLY', 'Una vez por semana', 'Descartables u otros productos que contás semanalmente.'],
                    ['MANUAL', 'Sólo cuando yo quiera', 'No aparece automáticamente en ningún control.'],
                  ] as const).map(([value, title, help]) => <label key={value} className={`cursor-pointer rounded-xl border p-4 ${controlFrequency === value ? 'border-blue-400 bg-blue-50' : 'border-slate-200'}`}><span className="flex items-center gap-2 font-bold"><input type="radio" name="control-frequency" value={value} checked={controlFrequency === value} onChange={() => setControlFrequency(value)}/>{title}</span><span className="mt-2 block text-sm text-slate-500">{help}</span></label>)}</div></div>
                  <div className="mt-5 grid gap-4 sm:grid-cols-3"><label className={`cursor-pointer rounded-xl border p-5 ${allowReturn ? 'border-emerald-400 bg-emerald-50' : 'border-slate-200'}`}><span className="flex items-center gap-2 font-bold"><input type="checkbox" checked={allowReturn} onChange={(event) => setAllowReturn(event.target.checked)}/><Recycle size={19}/>Vuelve al depósito</span><span className="mt-2 block text-sm text-slate-500">Quedó sin usar y vuelve al stock.</span></label><label className={`cursor-pointer rounded-xl border p-5 ${allowReusable ? 'border-blue-400 bg-blue-50' : 'border-slate-200'}`}><span className="flex items-center gap-2 font-bold"><input type="checkbox" checked={allowReusable} onChange={(event) => { setAllowReusable(event.target.checked); if (!event.target.checked) setReuseProductName('') }}/><Recycle size={19}/>Se reutiliza</span><span className="mt-2 block text-sm text-slate-500">Quedó preparado y puede usarse después.</span>{allowReusable && <span className="mt-4 block"><label className="label" htmlFor="reuse-product-name">¿En qué se reutiliza?</label><input id="reuse-product-name" className="field mt-1 bg-white" value={reuseProductName} onChange={(event) => setReuseProductName(event.target.value)} placeholder="Ej.: Pollo para empanadas"/><span className="mt-1 block text-xs text-blue-800">La app creará ese producto y lo elegirá automáticamente al cerrar.</span></span>}</label><label className={`cursor-pointer rounded-xl border p-5 ${allowLoss ? 'border-red-400 bg-red-50' : 'border-slate-200'}`}><span className="flex items-center gap-2 font-bold"><input type="checkbox" checked={allowLoss} onChange={(event) => setAllowLoss(event.target.checked)}/><TriangleAlert size={19}/>Se descarta</span><span className="mt-2 block text-sm text-slate-500">Se secó, venció, rompió o quedó en mal estado.</span></label></div>
                </section>}

                {step === 6 && <section>
                  <h4 className="text-xl font-bold">Revisá antes de crear</h4><p className="mt-1 text-sm text-slate-500">Así se va a comportar este producto.</p>
                  <div className="mt-5 space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-5">
                    <div><span className="text-xs font-bold uppercase tracking-wide text-slate-500">Producto original</span><p className="mt-1 text-lg font-bold">{name}</p><p className="text-sm text-slate-600">El stock se verá en {selectedUnit?.name ?? 'la unidad elegida'}.</p></div>
                    <div className="border-t border-slate-200 pt-4"><span className="text-xs font-bold uppercase tracking-wide text-slate-500">Cómo se mueve</span>{drafts.length === 0 && directSales.length === 0 ? <p className="mt-1 text-sm">Se carga y descuenta directamente en {selectedUnit?.name}.</p> : <ul className="mt-2 space-y-1 text-sm">{drafts.map((draft) => <li key={draft.id}>• 1 {draft.name} equivale a {formatQty(draft.conversionFactor)} {selectedUnit?.name}.</li>)}{directSales.map((form) => { const saleUnit = units.find((unit) => unit.id === form.unitId); return <li key={form.id}>• {form.name}: {formatQty(form.conversionFactor)} {saleUnit?.abbreviation}.</li> })}</ul>}</div>
                  <div className="border-t border-slate-200 pt-4"><span className="text-xs font-bold uppercase tracking-wide text-slate-500">Producto resultante</span>{transformations.length === 0 ? <p className="mt-1 text-sm">No se transforma.</p> : <><ul className="mt-2 space-y-3 text-sm">{transformations.map((draft) => { const resultUnit = units.find((unit) => unit.id === draft.outputUnitId); return <li key={draft.id}>• <strong>{name}</strong> se transforma en <strong>{draft.outputName}</strong>, medido en {resultUnit?.name}.{draft.outputSalesForms.length > 0 && <span className="mt-1 block pl-3 text-xs text-slate-600">Se venderá como: {draft.outputSalesForms.map((form) => { const saleUnit = units.find((unit) => unit.id === form.unitId); return `${form.name} (${formatQty(form.conversionFactor)} ${saleUnit?.abbreviation ?? ''})` }).join(', ')}.</span>}</li> })}</ul><p className="mt-2 text-xs font-semibold text-blue-700">La cantidad usada se indicará al iniciar la producción y el resultado real al cerrarla.</p></>}</div>
                    <div className="border-t border-slate-200 pt-4"><span className="text-xs font-bold uppercase tracking-wide text-slate-500">Sobrantes permitidos</span><p className="mt-1 text-sm">{[allowReturn && 'volver al depósito', allowReusable && 'reutilizarse', allowLoss && 'descartarse'].filter(Boolean).join(', ') || 'ninguna opción'}</p>{allowReusable && reuseProductName.trim() && <p className="mt-1 text-sm font-semibold text-blue-700">La reutilización irá a: {reuseProductName.trim()}.</p>}</div>
                    <div className="border-t border-slate-200 pt-4"><span className="text-xs font-bold uppercase tracking-wide text-slate-500">Cuándo se controla</span><p className="mt-1 text-sm">{controlFrequency === 'SHIFT' ? 'Aparecerá en cada turno y se descontará al cerrar.' : controlFrequency === 'WEEKLY' ? 'Aparecerá en el control semanal, separando uso normal y pérdida.' : 'Se cargará manualmente cuando haga falta.'}</p></div>
                  </div>
                </section>}

                {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-4 sm:px-6">
                <button type="button" className="btn-secondary" onClick={() => step === 1 ? setOpen(false) : setStep((current) => current - 1)}>{step === 1 ? 'Cancelar' : <><ArrowLeft size={16}/>Atrás</>}</button>
                {step < 6 ? <button key="continue" type="button" className="btn-primary" onClick={nextStep}>Continuar <ArrowRight size={16}/></button> : <button key="create" type="submit" className="btn-primary" disabled={busy}>{busy ? 'Creando…' : 'Crear producto'}</button>}
              </div>
            </form>
          </div>
        </div>
      )}

      {presentationProduct && (
        <PresentationManager
          product={presentationProduct}
          unit={units.find((item) => item.id === presentationProduct.base_unit_id)}
          products={products}
          onClose={() => setPresentationProduct(null)}
        />
      )}

      {editingProduct && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-900/40 p-3 sm:p-6">
          <div role="dialog" aria-modal="true" aria-labelledby="edit-product-title" className="panel my-auto w-full max-w-2xl overflow-hidden">
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4 sm:px-6">
              <div><h3 id="edit-product-title" className="text-lg font-bold">Editar producto</h3><p className="mt-1 text-sm text-slate-500">Cambiá solamente lo que necesites.</p></div>
              <button type="button" aria-label="Cerrar" className="p-2" onClick={() => setEditingProduct(null)}><X size={20}/></button>
            </div>
            <form onSubmit={saveProduct}>
              <div className="max-h-[70vh] space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div><label className="label" htmlFor="edit-product-name">Nombre</label><input id="edit-product-name" name="name" className="field" defaultValue={editingProduct.name} required autoFocus/></div>
                  <div><label className="label" htmlFor="edit-product-code">Código interno</label><input id="edit-product-code" name="internal_code" className="field" defaultValue={editingProduct.internal_code} required/></div>
                  <div><label className="label" htmlFor="edit-product-category">Categoría</label><select id="edit-product-category" name="category_id" className="field" defaultValue={editingProduct.category_id ?? ''}><option value="">Sin categoría</option>{categories.filter((category) => category.active).map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select></div>
                  <div><label className="label" htmlFor="edit-product-minimum">Avisarme cuando queden</label><input id="edit-product-minimum" name="minimum_stock" className="field" type="number" min="0" step="any" defaultValue={editingProduct.minimum_stock != null ? Number(editingProduct.minimum_stock) : ''} placeholder="Opcional"/></div>
                </div>
                <div><label className="label" htmlFor="edit-product-description">Nota <span className="font-normal text-slate-400">(opcional)</span></label><textarea id="edit-product-description" name="description" className="field min-h-20 py-2" defaultValue={editingProduct.description ?? ''}/></div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4"><p className="text-sm font-bold">Cómo se manejan los sobrantes</p><div className="mt-3 grid gap-3 sm:grid-cols-3"><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="allow_return_to_stock" defaultChecked={editingProduct.allow_return_to_stock}/>Vuelve al depósito</label><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="allow_reusable" defaultChecked={editingProduct.allow_reusable}/>Se reutiliza</label><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="allow_loss" defaultChecked={editingProduct.allow_loss}/>Puede descartarse</label></div></div>
                <div className="rounded-xl border border-blue-200 bg-blue-50 p-4"><label className="label" htmlFor="edit-control-frequency">¿Cuándo se controla?</label><select id="edit-control-frequency" name="control_frequency" className="field" defaultValue={productFrequency(editingProduct)}><option value="SHIFT">En cada turno</option><option value="WEEKLY">Una vez por semana</option><option value="MANUAL">Sólo cuando yo quiera</option></select><p className="mt-2 text-xs text-blue-800">El consumo normal y las pérdidas siempre se registran por separado.</p></div>
                <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900"><strong>La unidad del stock no cambia:</strong> {units.find((unit) => unit.id === editingProduct.base_unit_id)?.name ?? '—'}. Así los movimientos anteriores siguen siendo correctos.</div>
                {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-4 sm:px-6"><button type="button" className="btn-secondary" onClick={() => setEditingProduct(null)}>Cancelar</button><button className="btn-primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar cambios'}</button></div>
            </form>
          </div>
        </div>
      )}

      {productToRemove && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4">
          <div role="alertdialog" aria-modal="true" aria-labelledby="remove-product-title" className="panel w-full max-w-md p-6">
            <div className="grid h-11 w-11 place-items-center rounded-lg bg-red-50 text-red-700"><Trash2 size={21}/></div>
            <h3 id="remove-product-title" className="mt-4 text-xl font-bold">¿Quitar {productToRemove.name}?</h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">Ya no aparecerá al registrar entradas, producción o pérdidas. Su historial no se borra y podés recuperarlo cuando quieras.</p>
            {error && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            <div className="mt-6 flex justify-end gap-2"><button className="btn-secondary" onClick={() => setProductToRemove(null)}>Cancelar</button><button className="min-h-10 rounded-lg bg-red-700 px-4 text-sm font-bold text-white hover:bg-red-800" disabled={busy} onClick={removeProduct}>{busy ? 'Quitando…' : 'Sí, quitar'}</button></div>
          </div>
        </div>
      )}
    </div>
  )
}

function PresentationManager({ product, unit, products, onClose }: { product: Product; unit?: Unit; products: Product[]; onClose: () => void }) {
  const [items, setItems] = useState<Presentation[]>([])
  const [error, setError] = useState('')
  const [ruleEditor, setRuleEditor] = useState<Presentation | null>(null)
  const [ruleRows, setRuleRows] = useState<{ product_id: string; quantity: string }[]>([])
  const [savingRules, setSavingRules] = useState(false)
  const load = () => api<Presentation[]>(`/presentations?product_id=${product.id}`).then(setItems)

  useEffect(() => {
    load()
  }, [product.id])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const form = new FormData(event.currentTarget)
    try {
      await api('/presentations', {
        method: 'POST',
        body: JSON.stringify({
          product_id: product.id,
          name: form.get('name'),
          code: form.get('code') || null,
          conversion_factor: form.get('factor'),
          use_for_entry: ['entry', 'all'].includes(String(form.get('usage'))),
          use_for_consumption: ['production', 'all'].includes(String(form.get('usage'))),
          use_for_sale: ['sale', 'all'].includes(String(form.get('usage'))),
        }),
      })
      event.currentTarget.reset()
      await load()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo crear')
    }
  }

  function editRules(item: Presentation) {
    setError('')
    setRuleEditor(item)
    setRuleRows((item.consumption_rules ?? []).map((rule) => ({ product_id: rule.product_id, quantity: String(rule.quantity) })))
  }

  async function saveRules() {
    if (!ruleEditor) return
    setSavingRules(true)
    setError('')
    try {
      await api(`/presentations/${ruleEditor.id}`, {
        method: 'PUT',
        body: JSON.stringify({ consumption_rules: ruleRows.filter((row) => row.product_id && Number(row.quantity) > 0) }),
      })
      setRuleEditor(null)
      await load()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo guardar el consumo')
    } finally {
      setSavingRules(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="presentations-title" className="panel w-full max-w-2xl p-6">
        <div className="mb-5 flex items-start justify-between">
          <div>
            <h3 id="presentations-title" className="text-lg font-bold">Formas de {product.name}</h3>
            <p className="text-sm text-slate-500">Configurá cómo llega o cómo se vende. Para 250 gramos dentro de un stock en kilos, usá 0,25.</p>
          </div>
          <button aria-label="Cerrar" onClick={onClose} className="p-2"><X size={20} /></button>
        </div>
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_110px_150px_170px_auto]">
          <div>
            <label className="label" htmlFor="presentation-name">Nombre</label>
            <input id="presentation-name" name="name" className="field" placeholder="Ej.: Cajón" required />
          </div>
          <div>
            <label className="label" htmlFor="presentation-code">Código</label>
            <input id="presentation-code" name="code" className="field" placeholder="Opcional" />
          </div>
          <div>
            <label className="label" htmlFor="presentation-factor">Equivale a {unit?.abbreviation ?? 'unidad base'}</label>
            <input id="presentation-factor" name="factor" className="field" type="number" min="0.000001" step="any" placeholder="Ej.: 10 o 0,5" required />
          </div>
          <div><label className="label" htmlFor="presentation-usage">¿Para qué se usa?</label><select id="presentation-usage" name="usage" className="field"><option value="sale">Venta</option><option value="entry">Ingreso</option><option value="production">Envío a cocina</option><option value="all">En todos</option></select></div>
          <button className="btn-primary self-end"><Plus size={16} /> Agregar</button>
        </form>
        {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
        <div className="mt-5 overflow-hidden rounded-lg border border-slate-200">
          {items.length ? (
            <table className="w-full text-sm">
              <thead><tr className="bg-slate-50 text-left text-xs uppercase text-slate-500"><th className="px-3 py-2">Nombre</th><th className="px-3 py-2">Uso</th><th className="px-3 py-2">Consumo extra</th><th className="px-3 py-2 text-right">Equivalencia</th></tr></thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id} className="border-t"><td className="px-3 py-2 font-semibold">{item.name}</td><td className="px-3 py-2">{[item.use_for_entry && 'Ingreso', item.use_for_consumption && 'Cocina', item.use_for_sale && 'Venta'].filter(Boolean).join(', ')}</td><td className="px-3 py-2 text-xs text-slate-600">{item.use_for_sale ? <button type="button" className="font-bold text-blue-700 hover:underline" onClick={() => editRules(item)}>{item.consumption_rules?.length ? item.consumption_rules.map((rule) => `${products.find((candidate) => candidate.id === rule.product_id)?.name ?? 'Producto'} × ${formatQty(rule.quantity)}`).join(', ') : 'Configurar'}</button> : '—'}</td><td className="px-3 py-2 text-right">× {formatQty(item.conversion_factor)} {unit?.abbreviation}</td></tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="p-5 text-center text-sm text-slate-500">No hay presentaciones adicionales.</p>
          )}
        </div>
        {ruleEditor && <div className="mt-5 rounded-xl border border-blue-200 bg-blue-50 p-4"><div className="flex items-start justify-between gap-3"><div><h4 className="font-bold text-blue-950">¿Qué consume “{ruleEditor.name}”?</h4><p className="mt-1 text-sm text-blue-800">Por cada venta, la app descontará estas cantidades del stock.</p></div><button type="button" className="text-sm font-bold text-blue-700" onClick={() => setRuleEditor(null)}>Cerrar</button></div><div className="mt-3 space-y-2">{ruleRows.map((row, index) => <div key={`${ruleEditor.id}-${index}`} className="grid gap-2 sm:grid-cols-[1fr_130px_auto]"><select className="field bg-white" value={row.product_id} onChange={(event) => setRuleRows((rows) => rows.map((current, currentIndex) => currentIndex === index ? { ...current, product_id: event.target.value } : current))}><option value="">Elegí el producto que consume</option>{products.filter((candidate) => candidate.active && candidate.id !== product.id).map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}</select><input className="field bg-white" type="number" min="0.000001" step="any" placeholder="Cantidad" value={row.quantity} onChange={(event) => setRuleRows((rows) => rows.map((current, currentIndex) => currentIndex === index ? { ...current, quantity: event.target.value } : current))}/><button type="button" className="btn-secondary" onClick={() => setRuleRows((rows) => rows.filter((_, currentIndex) => currentIndex !== index))}>Quitar</button></div>)}<button type="button" className="btn-secondary" onClick={() => setRuleRows((rows) => [...rows, { product_id: '', quantity: '' }])}><Plus size={16}/>Agregar producto que consume</button></div><div className="mt-4 flex justify-end"><button type="button" className="btn-primary" disabled={savingRules} onClick={saveRules}>{savingRules ? 'Guardando…' : 'Guardar consumo'}</button></div></div>}
      </div>
    </div>
  )
}
