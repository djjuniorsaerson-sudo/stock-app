import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { Boxes, Camera, CheckCircle2, ChevronLeft, Info, PackagePlus, Search, Trash2, TriangleAlert } from 'lucide-react'
import { api, formatQty, idempotencyKey } from '../lib/api'
import type { Category, LossReason, Movement, Presentation, Product, StockRow } from '../types'

const MAX_PHOTO_BYTES = 8 * 1024 * 1024
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export function Operation({ type }: { type: 'entry' | 'loss' }) {
  const entry = type === 'entry'
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [stock, setStock] = useState<StockRow[]>([])
  const [presentations, setPresentations] = useState<Presentation[]>([])
  const [lossReasons, setLossReasons] = useState<LossReason[]>([])
  const [productId, setProductId] = useState('')
  const [productSearch, setProductSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [presentationId, setPresentationId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [reason, setReason] = useState('')
  const [reference, setReference] = useState('')
  const [observation, setObservation] = useState('')
  const [photo, setPhoto] = useState<File | null>(null)
  const [photoPreview, setPhotoPreview] = useState('')
  const [photoInputKey, setPhotoInputKey] = useState(0)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [success, setSuccess] = useState('')
  const [warning, setWarning] = useState('')
  const [error, setError] = useState('')
  const [key, setKey] = useState(idempotencyKey())

  useEffect(() => {
    api<Product[]>('/products').then(setProducts)
    api<Category[]>('/categories').then(setCategories)
    api<StockRow[]>('/stock?page_size=200').then(setStock)
    if (!entry) api<LossReason[]>('/loss-reasons?active_only=true').then(setLossReasons)
  }, [])

  useEffect(() => {
    setPresentationId('')
    if (productId) api<Presentation[]>(`/presentations?product_id=${productId}`).then(setPresentations)
    else setPresentations([])
  }, [productId])

  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview)
    }
  }, [photoPreview])

  const current = Number(stock.find((item) => item.product_id === productId)?.quantity ?? 0)
  const selectedProduct = products.find((item) => item.id === productId)
  const matchingProducts = products
    .filter((item) => item.active && (!entry || !item.production_only) && (!categoryFilter || item.category_id === categoryFilter) && `${item.internal_code} ${item.name}`.toLowerCase().includes(productSearch.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name))
  const productOptions = matchingProducts
  const presentation = presentations.find((item) => item.id === presentationId)
  const factor = Number(presentation?.conversion_factor ?? 1)
  const base = (Number(quantity) || 0) * factor
  const resulting = entry ? current + base : current - base
  const invalid = !productId || base <= 0 || (!entry && !reason) || resulting < 0

  function chooseProduct(id: string) {
    setProductId(id)
    setPresentationId('')
    setQuantity('')
    setConfirm(false)
  }

  function chooseAnotherProduct() {
    setProductId('')
    setProductSearch('')
    setPresentationId('')
    setQuantity('')
    setConfirm(false)
  }

  function clearPhoto() {
    setPhoto(null)
    setPhotoPreview('')
    setPhotoInputKey((value) => value + 1)
    setConfirm(false)
  }

  function selectPhoto(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0]
    if (!selected) return
    setError('')
    if (!PHOTO_TYPES.includes(selected.type)) {
      setError('La foto debe ser JPG, PNG o WebP.')
      event.target.value = ''
      return
    }
    if (selected.size > MAX_PHOTO_BYTES) {
      setError('La foto supera el límite de 8 MB.')
      event.target.value = ''
      return
    }
    setPhoto(selected)
    setPhotoPreview(URL.createObjectURL(selected))
    setConfirm(false)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    setSuccess('')
    setWarning('')
    if (!confirm) {
      setConfirm(true)
      return
    }

    setBusy(true)
    try {
      const movement = await api<Movement>(entry ? '/entries' : '/losses', {
        method: 'POST',
        body: JSON.stringify({
          product_id: productId,
          presentation_id: presentationId || null,
          quantity,
          reason: reason || null,
          reference: reference || null,
          observation: observation || null,
          idempotency_key: key,
        }),
      })

      if (photo) {
        const formData = new FormData()
        formData.append('photo', photo)
        try {
          await api(`/movements/${movement.id}/photo`, { method: 'POST', body: formData })
        } catch (photoError) {
          setWarning(
            `El movimiento se registró, pero la foto no pudo guardarse: ${
              photoError instanceof Error ? photoError.message : 'error desconocido'
            }`,
          )
        }
      }

      setSuccess(entry ? 'Entrada registrada correctamente' : 'Pérdida registrada correctamente')
      setStock((items) =>
        items.map((item) =>
          item.product_id === productId ? { ...item, quantity: String(resulting) } : item,
        ),
      )
      setQuantity('')
      setConfirm(false)
      setKey(idempotencyKey())
      clearPhoto()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo registrar')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-6">
        <p className="text-sm text-slate-500">
          {entry ? 'Entrada de mercadería' : 'Egreso por pérdida'}
        </p>
        <h2 className="mt-1 text-2xl font-bold">{entry ? productId ? 'Completá la entrada' : '¿Qué mercadería llegó?' : productId ? 'Completá la pérdida' : '¿Qué mercadería se perdió?'}</h2>
        <p className="mt-2 text-sm text-slate-600">{productId ? entry ? 'Indicá cuánto recibiste y agregá una foto u observación si hace falta.' : 'Indicá cuánto se perdió, elegí el motivo y agregá una foto u observación si hace falta.' : 'Tocá un producto para continuar.'}</p>
      </div>

      {success && (
        <div role="status" className="mb-5 flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">
          <CheckCircle2 size={20} /> {success}
        </div>
      )}
      {warning && (
        <div role="alert" className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          {warning}
        </div>
      )}

      <form onSubmit={submit} className="grid gap-6 lg:grid-cols-[1fr_330px]">
        {!productId ? (
          <section className="lg:col-span-2">
            <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
              <div className="relative w-full sm:max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18}/>
                <label className="sr-only" htmlFor="operation-product-search">Buscar producto</label>
                <input id="operation-product-search" className="field bg-white pl-10" value={productSearch} onChange={(event) => setProductSearch(event.target.value)} placeholder="Buscar producto…" autoComplete="off"/>
              </div>
              <div>
                <label className="sr-only" htmlFor="operation-category-filter">Filtrar por categoría</label>
                <select id="operation-category-filter" className="field bg-white" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
                  <option value="">Todas las categorías</option>
                  {categories.filter((category) => category.active).sort((a, b) => a.name.localeCompare(b.name)).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                </select>
              </div>
            </div>
            {productOptions.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{productOptions.map((item) => {
              const row = stock.find((stockItem) => stockItem.product_id === item.id)
              return <button key={item.id} type="button" className={`group min-h-36 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-quiet transition hover:-translate-y-0.5 focus:outline-none focus:ring-2 ${entry ? 'hover:border-emerald-400 hover:bg-emerald-50/40 focus:ring-emerald-500' : 'hover:border-red-300 hover:bg-red-50/40 focus:ring-red-500'}`} onClick={() => chooseProduct(item.id)}><span className={`grid h-10 w-10 place-items-center rounded-lg ${entry ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}><Boxes size={20}/></span><strong className="mt-4 block leading-tight text-slate-900">{item.name}</strong><span className="mt-1 block text-xs text-slate-500">Stock actual: {formatQty(row?.quantity ?? 0)} {row?.unit}</span></button>
            })}</div> : <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">No encontramos productos con esa búsqueda.</p>}
          </section>
        ) : <>
        <div className="panel p-5 sm:p-6">
          <button type="button" className="mb-5 inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:text-brand-900" onClick={chooseAnotherProduct}><ChevronLeft size={17}/> Elegir otro producto</button>
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <span className="label">Producto elegido</span>
              {selectedProduct && <div className={`flex items-center gap-3 rounded-lg border p-3 ${entry ? 'border-brand-200 bg-brand-50' : 'border-red-200 bg-red-50'}`}><span className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-white ${entry ? 'text-brand-700' : 'text-red-700'}`}><Boxes size={19}/></span><div className="min-w-0 flex-1"><p className="font-bold text-slate-900">{selectedProduct.name}</p><p className="mt-0.5 text-xs text-slate-500">Stock actual: {formatQty(current)} {stock.find((item) => item.product_id === productId)?.unit}</p></div></div>}
            </div>
            <div>
              <label className="label" htmlFor="presentation">{entry ? '¿Cómo llegó?' : '¿En qué forma?'}</label>
              <select
                className="field"
                id="presentation"
                value={presentationId}
                onChange={(event) => { setPresentationId(event.target.value); setConfirm(false) }}
                disabled={!productId}
              >
                <option value="">Unidad individual</option>
                {presentations.filter((item) => item.active && (entry ? item.use_for_entry !== false : item.use_for_consumption !== false)).map((item) => (
                  <option key={item.id} value={item.id}>{item.name} × {formatQty(item.conversion_factor)}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="quantity">{entry ? '¿Cuánto llegó?' : '¿Cuánto se perdió?'}</label>
              <input
                className="field"
                id="quantity"
                type="number"
                inputMode="decimal"
                min="0.000001"
                step="any"
                value={quantity}
                onChange={(event) => { setQuantity(event.target.value); setConfirm(false) }}
                placeholder="0"
                required
              />
            </div>
            {!entry && (
              <div className="sm:col-span-2">
                <label className="label" htmlFor="reason">Motivo</label>
                <select className="field" id="reason" value={reason} onChange={(event) => setReason(event.target.value)} required>
                  <option value="">Seleccionar motivo</option>
                  {lossReasons.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
                </select>
                {!lossReasons.length && <p className="mt-2 text-xs text-amber-700">No hay motivos activos. Crealos desde Configuración.</p>}
              </div>
            )}
            <details open className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50">
              <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-slate-700">{entry ? 'Comprobante, observación o foto' : 'Observación o foto'} <span className="font-normal text-slate-400">(opcional)</span></summary>
              <div className="space-y-5 border-t border-slate-200 p-4">
              {entry && <div><label className="label" htmlFor="reference">Comprobante o referencia</label><input className="field" id="reference" value={reference} onChange={(event) => setReference(event.target.value)} maxLength={160}/></div>}
              <div><label className="label" htmlFor="observation">Observación</label><textarea className="field min-h-24 py-3" id="observation" value={observation} onChange={(event) => setObservation(event.target.value)} maxLength={2000}/></div>
              <div>
              <span className="label">Foto de respaldo <span className="font-normal text-slate-400">(opcional)</span></span>
              {photoPreview ? (
                <div className="flex items-center gap-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <img src={photoPreview} alt="Vista previa de la evidencia" className="h-24 w-24 rounded-lg border border-slate-200 object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{photo?.name}</p>
                    <p className="mt-1 text-xs text-slate-500">La foto quedará vinculada a este movimiento.</p>
                  </div>
                  <button type="button" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700" onClick={clearPhoto} aria-label="Quitar foto">
                    <Trash2 size={18} />
                  </button>
                </div>
              ) : (
                <label className="flex min-h-24 cursor-pointer items-center justify-center gap-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 text-center text-sm font-semibold text-slate-700 hover:border-slate-400 hover:bg-slate-100">
                  <Camera size={22} />
                  <span>Sacar foto o elegir imagen<span className="mt-1 block text-xs font-normal text-slate-500">JPG, PNG o WebP · máximo 8 MB</span></span>
                  <input
                    key={photoInputKey}
                    className="sr-only"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    onChange={selectPhoto}
                  />
                </label>
              )}
              </div></div>
            </details>
          </div>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <div className="panel overflow-hidden">
            <div className={`flex items-center gap-3 border-b px-5 py-4 ${entry ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-red-200 bg-red-50 text-red-900'}`}>
              {entry ? <PackagePlus size={20} /> : <TriangleAlert size={20} />}
              <strong>Resumen</strong>
            </div>
            <dl className="space-y-4 p-5 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Stock actual</dt><dd className="font-semibold tabular-nums">{formatQty(current)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-500">{entry ? 'Entrada' : 'Pérdida'}</dt><dd className={`font-bold tabular-nums ${entry ? 'text-emerald-700' : 'text-red-700'}`}>{base > 0 ? `${entry ? '+' : '−'} ` : ''}{formatQty(base)}</dd></div>
              <div className="flex justify-between gap-3 border-t border-slate-200 pt-4"><dt className="font-semibold">Stock resultante</dt><dd className={`text-lg font-bold tabular-nums ${resulting < 0 ? 'text-red-700' : ''}`}>{formatQty(resulting)}</dd></div>
              {quantity && <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">{formatQty(quantity)} × {formatQty(factor)} = <strong>{formatQty(base)}</strong> en unidad base</div>}
              {photo && <div className="flex items-center gap-2 text-xs font-medium text-slate-600"><Camera size={15} /> Foto adjunta</div>}
            </dl>
          </div>
          {resulting < 0 && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">La pérdida supera el stock disponible.</p>}
          {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          {confirm && <p className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><Info className="mt-0.5 shrink-0" size={17} /> Revisá el resultado y volvé a confirmar. Esta operación no podrá editarse.</p>}
          <button className={`w-full ${entry ? 'btn-primary' : 'btn border-red-700 bg-red-700 text-white hover:bg-red-800'}`} disabled={invalid || busy}>
            {busy ? 'Registrando…' : confirm ? 'Confirmar operación' : entry ? 'Revisar entrada' : 'Revisar pérdida'}
          </button>
        </aside>
        </>}
      </form>
    </div>
  )
}
