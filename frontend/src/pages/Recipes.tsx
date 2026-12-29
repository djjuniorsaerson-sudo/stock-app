import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, BookOpen, CheckCircle2, ChefHat, PackagePlus, Plus, Trash2, X } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { api, formatQty, idempotencyKey } from '../lib/api'
import type { Product, Recipe, RecipeGroup, StockRow, Unit } from '../types'

type IngredientDraft = { id: string; productId: string; quantity: string }
const newIngredient = (): IngredientDraft => ({ id: idempotencyKey(), productId: '', quantity: '' })

export function Recipes() {
  const { can } = useAuth()
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [units, setUnits] = useState<Unit[]>([])
  const [groups, setGroups] = useState<RecipeGroup[]>([])
  const [stock, setStock] = useState<StockRow[]>([])
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(false)
  const [editingRecipe, setEditingRecipe] = useState<Recipe | null>(null)
  const [name, setName] = useState('')
  const [groupName, setGroupName] = useState('')
  const [outputMode, setOutputMode] = useState<'existing' | 'new'>('existing')
  const [outputId, setOutputId] = useState('')
  const [newOutputName, setNewOutputName] = useState('')
  const [newOutputUnitId, setNewOutputUnitId] = useState('')
  const [outputQty, setOutputQty] = useState('')
  const [notes, setNotes] = useState('')
  const [ingredients, setIngredients] = useState<IngredientDraft[]>([newIngredient()])
  const [producing, setProducing] = useState<Recipe | null>(null)
  const [productionQuantity, setProductionQuantity] = useState('')
  const [ingredientUsage, setIngredientUsage] = useState<Record<string, string>>({})
  const [productionNote, setProductionNote] = useState('')
  const [productionKey, setProductionKey] = useState(idempotencyKey())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [recipeSearch, setRecipeSearch] = useState('')
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null)
  const [groupManagerOpen, setGroupManagerOpen] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [savingGroup, setSavingGroup] = useState(false)

  const load = () => Promise.all([
    api<Recipe[]>('/recipes'), api<RecipeGroup[]>('/recipes/groups'), api<Product[]>('/products'), api<Unit[]>('/units'), api<StockRow[]>('/stock?page_size=200'),
  ]).then(([recipeRows, groupRows, productRows, unitRows, stockRows]) => {
    setRecipes(recipeRows); setGroups(groupRows); setProducts(productRows); setUnits(unitRows); setStock(stockRows)
  }).finally(() => setLoading(false))

  useEffect(() => { load() }, [])

  const unitById = useMemo(() => Object.fromEntries(units.map(unit => [unit.id, unit.abbreviation])), [units])
  const productById = useMemo(() => Object.fromEntries(products.map(product => [product.id, product])), [products])
  const stockById = useMemo(() => Object.fromEntries(stock.map(row => [row.product_id, row])), [stock])
  const chosenIds = ingredients.map(item => item.productId).filter(Boolean)
  const outputReady = outputMode === 'existing' ? Boolean(outputId) : Boolean(newOutputName.trim() && newOutputUnitId)
  const outputUnit = outputMode === 'existing' ? unitById[productById[outputId]?.base_unit_id] ?? '' : unitById[newOutputUnitId] ?? ''
  const formInvalid = !name.trim() || !outputReady || !outputQty || Number(outputQty) <= 0
    || ingredients.some(item => !item.productId || !item.quantity || Number(item.quantity) <= 0)
    || new Set(chosenIds).size !== chosenIds.length
    || (outputMode === 'existing' && chosenIds.includes(outputId))

  function beginRecipe() {
    setEditingRecipe(null); setName(''); setGroupName(''); setOutputMode('existing'); setOutputId(''); setNewOutputName(''); setNewOutputUnitId('')
    setOutputQty(''); setNotes(''); setIngredients([newIngredient()]); setError(''); setSuccess(''); setOpen(true)
  }

  function beginEditRecipe(recipe: Recipe) {
    setEditingRecipe(recipe)
    setName(recipe.name)
    setGroupName(recipe.group_name ?? '')
    setOutputMode('existing')
    setOutputId(recipe.output_product_id)
    setNewOutputName(''); setNewOutputUnitId('')
    setOutputQty(String(recipe.output_quantity))
    setNotes(recipe.notes ?? '')
    setIngredients(recipe.ingredients.map(item => ({ id: idempotencyKey(), productId: item.product_id, quantity: String(item.quantity) })))
    setError(''); setSuccess(''); setOpen(true)
  }

  function changeIngredient(id: string, changes: Partial<IngredientDraft>) {
    setIngredients(items => items.map(item => item.id === id ? { ...item, ...changes } : item))
  }

  async function saveRecipe() {
    if (formInvalid) return
    setBusy(true); setError('')
    try {
      await api(editingRecipe ? `/recipes/${editingRecipe.id}` : '/recipes', { method: editingRecipe ? 'PUT' : 'POST', body: JSON.stringify({
        name: name.trim(),
        group_name: groupName.trim() || null,
        output_product_id: outputMode === 'existing' ? outputId : null,
        ...(editingRecipe ? {} : { new_output_product: outputMode === 'new' ? { name: newOutputName.trim(), base_unit_id: newOutputUnitId } : null }),
        output_quantity: outputQty,
        notes: notes.trim() || null,
        ingredients: ingredients.map(item => ({ product_id: item.productId, quantity: item.quantity })),
      }) })
      setOpen(false); setSuccess(editingRecipe ? 'Receta actualizada.' : 'Receta creada y conectada con su producto terminado.'); setEditingRecipe(null); await load()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo crear la receta')
    } finally { setBusy(false) }
  }

  async function removeRecipe(recipe: Recipe) {
    if (!window.confirm(`¿Eliminar la receta “${recipe.name}”?`)) return
    setError('')
    try {
      await api(`/recipes/${recipe.id}`, { method: 'DELETE' })
      setSuccess('Receta eliminada.')
      await load()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo eliminar la receta')
    }
  }

  async function createGroup() {
    if (!newGroupName.trim()) return
    setSavingGroup(true); setError('')
    try {
      const group = await api<RecipeGroup>('/recipes/groups', { method: 'POST', body: JSON.stringify({ name: newGroupName.trim() }) })
      setGroups(current => [...current, group].sort((a, b) => a.name.localeCompare(b.name)))
      setGroupName(group.name)
      setNewGroupName('')
      setGroupManagerOpen(false)
      setSuccess('Grupo creado.')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo crear el grupo')
    } finally { setSavingGroup(false) }
  }

  function beginProduction(recipe: Recipe) {
    setProducing(recipe)
    setProductionQuantity(formatInputNumber(Number(recipe.output_quantity)))
    setIngredientUsage(Object.fromEntries(recipe.ingredients.map(item => [item.product_id, formatInputNumber(Number(item.quantity))])))
    setProductionNote(''); setProductionKey(idempotencyKey()); setError(''); setSuccess('')
  }

  function formatInputNumber(value: number) {
    return Number.isFinite(value) ? value.toFixed(6).replace(/\.?0+$/, '') : ''
  }

  function estimatedUsage(item: Recipe['ingredients'][number], quantity = Number(productionQuantity || 0)) {
    if (!producing || Number(producing.output_quantity) <= 0) return 0
    return Number(item.quantity) * quantity / Number(producing.output_quantity)
  }

  function changeProductionQuantity(value: string) {
    setProductionQuantity(value)
    const quantity = Number(value || 0)
    if (producing) {
      setIngredientUsage(Object.fromEntries(producing.ingredients.map(item => [item.product_id, formatInputNumber(estimatedUsage(item, quantity))])))
    }
  }

  const quantityToProduce = Number(productionQuantity || 0)
  const invalidUsage = producing?.ingredients.some(item => Number(ingredientUsage[item.product_id] || 0) <= 0) ?? true
  const shortages = producing?.ingredients.filter(item => Number(stockById[item.product_id]?.quantity ?? 0) < Number(ingredientUsage[item.product_id] || 0)) ?? []
  const visibleRecipes = recipes.filter(recipe => {
    const query = recipeSearch.trim().toLowerCase()
    const belongsToSelectedGroup = selectedGroup === '__ungrouped__' ? !recipe.group_name : recipe.group_name === selectedGroup
    return Boolean(selectedGroup) && belongsToSelectedGroup
      && (!query || `${recipe.name} ${recipe.group_name ?? ''} ${recipe.output_product_name}`.toLowerCase().includes(query))
  })

  const groupCards = Array.from(new Set([
    ...groups.map(group => group.name),
    ...recipes.map(recipe => recipe.group_name).filter(Boolean) as string[],
  ])).sort((a, b) => a.localeCompare(b)).map(name => ({
    name,
    count: recipes.filter(recipe => recipe.group_name === name).length,
  }))
  const ungroupedCount = recipes.filter(recipe => !recipe.group_name).length

  async function produce() {
    if (!producing || quantityToProduce <= 0 || invalidUsage || shortages.length) return
    setBusy(true); setError('')
    try {
      await api(`/recipes/${producing.id}/produce`, { method: 'POST', body: JSON.stringify({
        quantity_to_produce: productionQuantity,
        ingredient_quantities: producing.ingredients.map(item => ({ product_id: item.product_id, quantity: ingredientUsage[item.product_id] })),
        observation: productionNote.trim() || null,
        idempotency_key: productionKey,
      }) })
      setProducing(null); setSuccess('Producción registrada. Ingredientes descontados y producto terminado agregado.'); await load()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo producir la receta')
    } finally { setBusy(false) }
  }

  return <div className="space-y-5">
    {success && <div role="status" className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800"><CheckCircle2 size={20} />{success}</div>}
    {!open && !producing && error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-sm font-medium text-brand-700">Producción por ingredientes</p><h2 className="mt-1 text-2xl font-bold">Recetario</h2><p className="mt-1 text-sm text-slate-500">Definí qué lleva cada comida y producila descontando el stock automáticamente.</p></div>{can('products.edit') && <button className="btn-primary" onClick={beginRecipe}><Plus size={17} />Nueva receta</button>}</div>

    {!loading && <div className="flex flex-col gap-3"><div className="flex justify-end"><button type="button" className="btn-secondary" onClick={() => setGroupManagerOpen(value => !value)}>{groupManagerOpen ? 'Cerrar grupos' : 'Crear grupo'}</button></div>{groupManagerOpen && <div className="rounded-xl border border-blue-200 bg-blue-50 p-4"><p className="font-bold text-blue-950">Crear un grupo de recetas</p><p className="mt-1 text-sm text-blue-800">Después lo vas a poder elegir al crear o editar una receta.</p><div className="mt-3 flex gap-2"><input className="field bg-white" value={newGroupName} onChange={event => setNewGroupName(event.target.value)} placeholder="Ej.: Empanadas"/><button type="button" className="btn-primary shrink-0" disabled={savingGroup || newGroupName.trim().length < 2} onClick={createGroup}>{savingGroup ? 'Creando…' : 'Crear grupo'}</button></div></div>}{selectedGroup && recipes.length > 0 && <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]"><input className="field bg-white" value={recipeSearch} onChange={event => setRecipeSearch(event.target.value)} placeholder="Buscar receta o producto terminado…"/></div>}</div>}
    {!loading && !selectedGroup && <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{groupCards.map(group => <button type="button" key={group.name} className="panel p-5 text-left transition hover:-translate-y-0.5 hover:border-brand-300" onClick={() => { setSelectedGroup(group.name); setRecipeSearch('') }}><span className="grid h-11 w-11 place-items-center rounded-lg bg-amber-50 text-amber-700"><BookOpen size={22}/></span><h3 className="mt-4 text-lg font-bold">{group.name}</h3><p className="mt-1 text-sm text-slate-500">{group.count} {group.count === 1 ? 'receta' : 'recetas'}</p></button>)}{ungroupedCount > 0 && <button type="button" className="panel p-5 text-left transition hover:-translate-y-0.5 hover:border-slate-400" onClick={() => { setSelectedGroup('__ungrouped__'); setRecipeSearch('') }}><span className="grid h-11 w-11 place-items-center rounded-lg bg-slate-100 text-slate-600"><BookOpen size={22}/></span><h3 className="mt-4 text-lg font-bold">Sin grupo</h3><p className="mt-1 text-sm text-slate-500">{ungroupedCount} {ungroupedCount === 1 ? 'receta' : 'recetas'}</p></button>}{!groupCards.length && !ungroupedCount && <div className="panel p-8 text-center sm:col-span-2 lg:col-span-3"><BookOpen className="mx-auto text-slate-400" size={34}/><h3 className="mt-3 font-bold">Todavía no hay recetas</h3><p className="mt-1 text-sm text-slate-500">Creá la primera para empezar a producir comidas.</p></div>}</div>}
    {selectedGroup && <><button type="button" className="inline-flex items-center gap-2 text-sm font-bold text-brand-700" onClick={() => { setSelectedGroup(null); setRecipeSearch('') }}>← Volver a grupos</button>{loading ? <div className="panel p-8 text-center text-sm text-slate-500">Cargando recetas…</div> : visibleRecipes.length ? <div className="grid gap-4 lg:grid-cols-2">{visibleRecipes.map(recipe => <article key={recipe.id} className="panel overflow-hidden"><div className="flex items-start gap-3 border-b border-slate-200 p-5"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-amber-50 text-amber-700"><BookOpen size={22} /></span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="font-bold">{recipe.name}</h3>{recipe.group_name && <span className="rounded-full bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600">{recipe.group_name}</span>}</div><p className="mt-1 text-sm text-slate-500">Receta de referencia para {formatQty(recipe.output_quantity)} {recipe.output_unit} de <strong>{recipe.output_product_name}</strong></p></div>{can('shifts.create') && <button className="btn-primary" onClick={() => beginProduction(recipe)}><ChefHat size={16} />Producir</button>}</div><div className="p-5"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Ingredientes de referencia</p><ul className="mt-3 divide-y divide-slate-100">{recipe.ingredients.map(item => <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-sm"><span>{item.product_name}</span><strong>{formatQty(item.quantity)} {item.unit}</strong></li>)}</ul>{recipe.notes && <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">{recipe.notes}</p>}<div className="mt-4 flex justify-end gap-2 border-t border-slate-100 pt-3">{can('products.edit') && <><button type="button" className="btn-secondary" onClick={() => beginEditRecipe(recipe)}>Editar</button><button type="button" className="btn-secondary text-red-700 hover:bg-red-50" onClick={() => removeRecipe(recipe)}><Trash2 size={16}/>Eliminar</button></>}</div></div></article>)}</div> : <div className="panel p-8 text-center"><BookOpen className="mx-auto text-slate-400" size={34}/><h3 className="mt-3 font-bold">No encontramos recetas</h3><p className="mt-1 text-sm text-slate-500">Probá con otro texto.</p></div>}</>}

    {open && <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-900/45 p-3"><div role="dialog" aria-modal="true" aria-labelledby="recipe-title" className="panel my-auto w-full max-w-3xl overflow-hidden">
      <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4"><div><p className="text-sm font-medium text-brand-700">{editingRecipe ? 'Editar receta' : 'Nueva receta'}</p><h3 id="recipe-title" className="mt-1 text-xl font-bold">¿Qué comida vas a preparar?</h3></div><button aria-label="Cerrar" className="p-2" onClick={() => setOpen(false)}><X size={20} /></button></div>
      <div className="max-h-[72vh] space-y-5 overflow-y-auto p-5">
        <div className="grid gap-3 sm:grid-cols-2"><div><label className="label" htmlFor="recipe-name">Nombre de la receta</label><input id="recipe-name" className="field" value={name} onChange={event => setName(event.target.value)} placeholder="Ej.: Empanadas de pollo" /></div><div><label className="label" htmlFor="recipe-group">Grupo</label><div className="flex gap-2"><select id="recipe-group" className="field" value={groupName} onChange={event => setGroupName(event.target.value)}><option value="">Sin grupo</option>{groupName && !groups.some(group => group.name === groupName) && <option value={groupName}>{groupName}</option>}{groups.map(group => <option key={group.id} value={group.name}>{group.name}</option>)}</select><button type="button" className="btn-secondary shrink-0" onClick={() => setGroupManagerOpen(true)}>Nuevo</button></div></div></div>
        <section className="rounded-xl border border-slate-200 p-4">
          <h4 className="font-bold">¿Qué producto vas a obtener?</h4><p className="mt-1 text-sm text-slate-500">La cantidad producida se sumará al stock de este producto.</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <button type="button" className={`rounded-lg border p-3 text-left ${outputMode === 'existing' ? 'border-brand-500 bg-brand-50 text-brand-900' : 'border-slate-200'}`} onClick={() => setOutputMode('existing')}><strong className="block">Elegir uno existente</strong><span className="text-xs">Si ya creaste Empanadas u otro producto.</span></button>
            <button type="button" disabled={Boolean(editingRecipe)} className={`rounded-lg border p-3 text-left ${outputMode === 'new' ? 'border-brand-500 bg-brand-50 text-brand-900' : 'border-slate-200'} disabled:cursor-not-allowed disabled:opacity-50`} onClick={() => setOutputMode('new')}><strong className="flex items-center gap-2"><PackagePlus size={17} />Crear producto terminado</strong><span className="text-xs">Se crea junto con la receta.</span></button>
          </div>
          {outputMode === 'existing' ? <div className="mt-4"><label className="label" htmlFor="recipe-output">Producto terminado</label><select id="recipe-output" className="field" value={outputId} onChange={event => setOutputId(event.target.value)}><option value="">Elegir producto terminado</option>{products.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}</select></div> : <div className="mt-4 grid gap-3 sm:grid-cols-2"><div><label className="label" htmlFor="new-output-name">Nombre del producto terminado</label><input id="new-output-name" className="field" value={newOutputName} onChange={event => setNewOutputName(event.target.value)} placeholder="Ej.: Empanadas de pollo" /></div><div><label className="label" htmlFor="new-output-unit">¿Cómo se cuenta?</label><select id="new-output-unit" className="field" value={newOutputUnitId} onChange={event => setNewOutputUnitId(event.target.value)}><option value="">Elegir unidad</option>{units.filter(unit => unit.active).map(unit => <option key={unit.id} value={unit.id}>{unit.name} ({unit.abbreviation})</option>)}</select></div><p className="sm:col-span-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Este producto se obtiene en producción: no aparecerá como mercadería recibida.</p></div>}
          <div className="mt-4"><label className="label" htmlFor="recipe-output-qty">¿Para cuántas unidades es esta receta?</label><div className="flex max-w-sm items-center gap-2"><input id="recipe-output-qty" className="field" type="number" min="0.000001" step="any" value={outputQty} onChange={event => setOutputQty(event.target.value)} placeholder="Ej.: 300" /><strong className="text-sm text-slate-500">{outputUnit}</strong></div><p className="mt-1 text-xs text-slate-500">Después podrás producir 100, 300 o la cantidad que necesites.</p></div>
        </section>
        <div><div className="flex items-end justify-between gap-3"><div><h4 className="font-bold">¿Qué ingredientes necesitás?</h4><p className="text-sm text-slate-500">Indicá lo necesario para la cantidad de referencia.</p></div><button type="button" className="btn-secondary" onClick={() => setIngredients(items => [...items, newIngredient()])}><Plus size={16} />Agregar</button></div><div className="mt-3 space-y-3">{ingredients.map((item, index) => <div key={item.id} className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-[1fr_180px_auto]"><div><label className="sr-only" htmlFor={`ingredient-${item.id}`}>Ingrediente {index + 1}</label><select id={`ingredient-${item.id}`} className="field bg-white" value={item.productId} onChange={event => changeIngredient(item.id, { productId: event.target.value })}><option value="">Elegir ingrediente</option>{products.filter(product => outputMode === 'new' || product.id !== outputId).map(product => <option key={product.id} value={product.id} disabled={chosenIds.includes(product.id) && item.productId !== product.id}>{product.name}</option>)}</select></div><div className="flex items-center gap-2"><input aria-label={`Cantidad del ingrediente ${index + 1}`} className="field bg-white" type="number" min="0.000001" step="any" value={item.quantity} onChange={event => changeIngredient(item.id, { quantity: event.target.value })} placeholder="Cantidad" /><strong className="text-xs text-slate-500">{unitById[productById[item.productId]?.base_unit_id] ?? ''}</strong></div><button type="button" aria-label={`Quitar ingrediente ${index + 1}`} className="grid h-11 w-11 place-items-center rounded-lg text-red-700 hover:bg-red-50" disabled={ingredients.length === 1} onClick={() => setIngredients(items => items.filter(current => current.id !== item.id))}><Trash2 size={18} /></button></div>)}</div></div>
        <div><label className="label" htmlFor="recipe-notes">Instrucciones u observación <span className="font-normal text-slate-400">(opcional)</span></label><textarea id="recipe-notes" className="field min-h-20 py-2" value={notes} onChange={event => setNotes(event.target.value)} placeholder="Ej.: mezclar el picadillo con los condimentos…" /></div>
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      </div>
      <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 p-4"><button className="btn-secondary" onClick={() => setOpen(false)}>Cancelar</button><button className="btn-primary" disabled={formInvalid || busy} onClick={saveRecipe}>{busy ? 'Guardando…' : editingRecipe ? 'Guardar cambios' : 'Crear receta'}</button></div>
    </div></div>}

    {producing && <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-900/45 p-3"><div role="dialog" aria-modal="true" aria-labelledby="produce-title" className="panel my-auto w-full max-w-2xl overflow-hidden">
      <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4"><div><p className="text-sm font-medium text-brand-700">Producir receta</p><h3 id="produce-title" className="mt-1 text-xl font-bold">{producing.name}</h3></div><button aria-label="Cerrar" className="p-2" onClick={() => setProducing(null)}><X size={20} /></button></div>
      <div className="max-h-[72vh] space-y-5 overflow-y-auto p-5">
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-4"><label className="label" htmlFor="production-quantity">¿Cuántas {producing.output_product_name} hiciste?</label><div className="flex max-w-sm items-center gap-2"><input id="production-quantity" className="field bg-white text-lg font-bold" type="number" min="0.000001" step="any" value={productionQuantity} onChange={event => changeProductionQuantity(event.target.value)} /><strong className="text-sm text-slate-600">{producing.output_unit}</strong></div><p className="mt-2 text-xs text-blue-800">La receta de referencia es para {formatQty(producing.output_quantity)} {producing.output_unit}. StockApp calcula todo proporcionalmente.</p></div>
        <div className="rounded-xl border border-slate-200"><div className="border-b border-slate-200 bg-slate-50 px-4 py-3"><strong className="text-sm">Revisá lo que usaste</strong><p className="mt-1 text-xs text-slate-500">Ya calculamos una estimación. Corregila si en la cocina se usó otra cantidad.</p></div><div className="divide-y divide-slate-100">{producing.ingredients.map(item => { const estimated = estimatedUsage(item); const available = Number(stockById[item.product_id]?.quantity ?? 0); const real = ingredientUsage[item.product_id] ?? ''; return <div key={item.id} className="grid gap-3 px-4 py-3 sm:grid-cols-[1fr_190px] sm:items-end"><div><strong className="text-sm">{item.product_name}</strong><p className="mt-1 text-xs text-slate-500">Estimado: {formatQty(estimated)} {item.unit} · Hay {formatQty(available)} {item.unit}</p></div><div><label className="label" htmlFor={`usage-${item.id}`}>Cantidad real usada</label><div className="flex items-center gap-2"><input id={`usage-${item.id}`} className="field" type="number" min="0.000001" step="any" value={real} onChange={event => setIngredientUsage(current => ({ ...current, [item.product_id]: event.target.value }))} /><strong className="text-xs text-slate-500">{item.unit}</strong></div></div></div> })}</div><div className="flex items-center justify-between gap-3 border-t border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"><span>Se agregarán al stock de <strong>{producing.output_product_name}</strong></span><strong>{formatQty(quantityToProduce)} {producing.output_unit}</strong></div></div>
        {shortages.length > 0 && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">No alcanza el stock de: {shortages.map(item => item.product_name).join(', ')}.</p>}
        <div><label className="label" htmlFor="production-note">Observación <span className="font-normal text-slate-400">(opcional)</span></label><input id="production-note" className="field" value={productionNote} onChange={event => setProductionNote(event.target.value)} /></div>{error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      </div>
      <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 p-4"><button className="btn-secondary" onClick={() => setProducing(null)}>Cancelar</button><button className="btn-primary" disabled={busy || quantityToProduce <= 0 || invalidUsage || shortages.length > 0} onClick={produce}>{busy ? 'Produciendo…' : <>Confirmar producción <ArrowRight size={16} /></>}</button></div>
    </div></div>}
  </div>
}
