import { useEffect, useState, type FormEvent } from 'react'
import { AlertTriangle, Boxes, CheckCircle2, FolderTree, Pencil, Plus, Ruler, Save, X } from 'lucide-react'
import { api } from '../lib/api'
import type { Category, LossReason, StorageLocation, Unit } from '../types'

type Editing = { id: string; name: string; description?: string; active: boolean }
type EditingUnit = Unit

export function Settings() {
  const [categories, setCategories] = useState<Category[]>([])
  const [reasons, setReasons] = useState<LossReason[]>([])
  const [units, setUnits] = useState<Unit[]>([])
  const [locations, setLocations] = useState<StorageLocation[]>([])
  const [categoryName, setCategoryName] = useState('')
  const [categoryDescription, setCategoryDescription] = useState('')
  const [reasonName, setReasonName] = useState('')
  const [unitName, setUnitName] = useState('')
  const [unitAbbreviation, setUnitAbbreviation] = useState('')
  const [unitType, setUnitType] = useState('count')
  const [unitDecimals, setUnitDecimals] = useState('0')
  const [locationName, setLocationName] = useState('')
  const [editingCategory, setEditingCategory] = useState<Editing | null>(null)
  const [editingReason, setEditingReason] = useState<Editing | null>(null)
  const [editingUnit, setEditingUnit] = useState<EditingUnit | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const load = () => Promise.all([
    api<Category[]>('/categories'),
    api<LossReason[]>('/loss-reasons'),
    api<Unit[]>('/units'),
    api<StorageLocation[]>('/locations?include_inactive=true'),
  ]).then(([categoryList, reasonList, unitList, locationList]) => {
    setCategories(categoryList)
    setReasons(reasonList)
    setUnits(unitList)
    setLocations(locationList)
  })

  useEffect(() => { load().catch((requestError) => setError(requestError instanceof Error ? requestError.message : 'No se pudo cargar la configuración')) }, [])

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true); setError(''); setSuccess('')
    try { await action(); await load(); setSuccess(message) }
    catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'No se pudo guardar') }
    finally { setBusy(false) }
  }

  function createCategory(event: FormEvent) {
    event.preventDefault()
    run(() => api('/categories', { method: 'POST', body: JSON.stringify({ name: categoryName, description: categoryDescription || null }) }), 'Categoría creada.').then(() => { setCategoryName(''); setCategoryDescription('') })
  }

  function createReason(event: FormEvent) {
    event.preventDefault()
    run(() => api('/loss-reasons', { method: 'POST', body: JSON.stringify({ name: reasonName }) }), 'Motivo de pérdida creado.').then(() => setReasonName(''))
  }

  function createUnit(event: FormEvent) {
    event.preventDefault()
    run(
      () => api('/units', {
        method: 'POST',
        body: JSON.stringify({
          name: unitName,
          abbreviation: unitAbbreviation,
          unit_type: unitType,
          decimal_places: Number(unitDecimals),
        }),
      }),
      'Unidad creada. Ya podés usarla al crear productos.',
    ).then(() => { setUnitName(''); setUnitAbbreviation(''); setUnitType('count'); setUnitDecimals('0') })
  }

  function createLocation(event: FormEvent) {
    event.preventDefault()
    run(() => api('/locations', { method: 'POST', body: JSON.stringify({ name: locationName }) }), 'Ubicación creada.').then(() => setLocationName(''))
  }

  const toggleLocation = (location: StorageLocation) => run(
    () => api(`/locations/${location.id}`, { method: 'PUT', body: JSON.stringify({ name: location.name, active: !location.active }) }),
    'Ubicación actualizada.',
  )

  const saveCategory = () => editingCategory && run(
    () => api(`/categories/${editingCategory.id}`, { method: 'PUT', body: JSON.stringify({ name: editingCategory.name, description: editingCategory.description || null, active: editingCategory.active }) }),
    'Categoría actualizada.',
  ).then(() => setEditingCategory(null))

  const saveReason = () => editingReason && run(
    () => api(`/loss-reasons/${editingReason.id}`, { method: 'PUT', body: JSON.stringify({ name: editingReason.name, active: editingReason.active }) }),
    'Motivo de pérdida actualizado.',
  ).then(() => setEditingReason(null))

  const saveUnit = () => editingUnit && run(
    () => api(`/units/${editingUnit.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        name: editingUnit.name,
        abbreviation: editingUnit.abbreviation,
        unit_type: editingUnit.unit_type,
        decimal_places: editingUnit.decimal_places,
        active: editingUnit.active,
      }),
    }),
    'Unidad actualizada.',
  ).then(() => setEditingUnit(null))

  return <div className="mx-auto max-w-5xl space-y-6">
    <div><p className="text-sm font-medium text-brand-700">Catálogos del sistema</p><h2 className="mt-1 text-2xl font-bold">Configuración</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Definí las opciones que usa el equipo al cargar productos y registrar pérdidas.</p></div>
    {success && <div role="status" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800"><CheckCircle2 size={18}/>{success}</div>}
    {error && <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"><AlertTriangle size={18}/>{error}</div>}

    <section className="panel overflow-hidden">
      <div className="border-b border-slate-200 p-5"><div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-lg bg-emerald-50 text-emerald-700"><Boxes size={20}/></span><div><h3 className="font-bold">Freezers y heladeras</h3><p className="text-sm text-slate-500">Creá cada lugar y elegilo desde el selector de arriba. Cada uno tiene su propio stock e historial.</p></div></div></div>
      <form onSubmit={createLocation} className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50 p-4 sm:flex-row"><div className="flex-1"><label className="label" htmlFor="new-location">Nombre del lugar</label><input id="new-location" className="field bg-white" value={locationName} onChange={(event)=>setLocationName(event.target.value)} placeholder="Ej.: Freezer de producción" maxLength={120} required/></div><button className="btn-primary self-end" disabled={busy || !locationName.trim()}><Plus size={16}/>Agregar lugar</button></form>
      <div className="divide-y divide-slate-100">{locations.map((location) => <div key={location.id} className="flex items-center gap-3 px-5 py-3"><span className={`size-2 rounded-full ${location.active?'bg-emerald-500':'bg-slate-300'}`}/><span className={`flex-1 text-sm font-semibold ${location.active?'':'text-slate-400'}`}>{location.name}</span><span className="text-xs text-slate-500">{location.active?'Activa':'Inactiva'}</span><button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={busy || locations.filter((item)=>item.active).length === 1 && location.active} onClick={()=>toggleLocation(location)}>{location.active?'Desactivar':'Activar'}</button></div>)}</div>
    </section>

    <section className="panel overflow-hidden">
      <div className="border-b border-slate-200 p-5"><div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-lg bg-red-50 text-red-700"><AlertTriangle size={20}/></span><div><h3 className="font-bold">Motivos de pérdida</h3><p className="text-sm text-slate-500">Son las opciones que aparecen al descontar una pérdida o anotar el resultado de una producción.</p></div></div></div>
      <form onSubmit={createReason} className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50 p-4 sm:flex-row"><div className="flex-1"><label className="label" htmlFor="new-loss-reason">Nombre del nuevo motivo</label><input id="new-loss-reason" className="field bg-white" value={reasonName} onChange={(event) => setReasonName(event.target.value)} placeholder="Ej.: Cocción excesiva" maxLength={100} required/></div><button className="btn-primary self-end" disabled={busy || !reasonName.trim()}><Plus size={16}/>Agregar motivo</button></form>
      <div className="divide-y divide-slate-100">{reasons.map((reason) => editingReason?.id === reason.id ? <div key={reason.id} className="grid gap-3 p-4 sm:grid-cols-[1fr_auto_auto]"><input aria-label="Nombre del motivo" className="field" value={editingReason.name} onChange={(event) => setEditingReason({...editingReason, name:event.target.value})}/><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={editingReason.active} onChange={(event) => setEditingReason({...editingReason, active:event.target.checked})}/>Activo</label><div className="flex gap-2"><button className="btn-primary" type="button" disabled={busy || !editingReason.name.trim()} onClick={saveReason}><Save size={16}/>Guardar</button><button className="btn-secondary px-3" type="button" aria-label="Cancelar edición" onClick={() => setEditingReason(null)}><X size={16}/></button></div></div> : <div key={reason.id} className="flex items-center gap-3 px-5 py-3"><span className={`size-2 rounded-full ${reason.active?'bg-emerald-500':'bg-slate-300'}`}/><span className={`flex-1 text-sm font-semibold ${reason.active?'':'text-slate-400'}`}>{reason.name}</span><span className="text-xs text-slate-500">{reason.active?'Activo':'Inactivo'}</span><button type="button" className="p-2 text-slate-500 hover:text-brand-700" aria-label={`Editar ${reason.name}`} onClick={() => setEditingReason({...reason})}><Pencil size={16}/></button></div>)}</div>
    </section>

    <section className="panel overflow-hidden">
      <div className="border-b border-slate-200 p-5"><div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-lg bg-brand-50 text-brand-700"><FolderTree size={20}/></span><div><h3 className="font-bold">Categorías de productos</h3><p className="text-sm text-slate-500">Agrupan productos como Carnes, Bebidas, Verdulería o Descartables.</p></div></div></div>
      <form onSubmit={createCategory} className="grid gap-3 border-b border-slate-200 bg-slate-50 p-4 sm:grid-cols-[1fr_1.5fr_auto]"><div><label className="label" htmlFor="new-category">Nombre</label><input id="new-category" className="field bg-white" value={categoryName} onChange={(event) => setCategoryName(event.target.value)} placeholder="Ej.: Congelados" maxLength={100} required/></div><div><label className="label" htmlFor="new-category-description">Descripción <span className="font-normal text-slate-400">(opcional)</span></label><input id="new-category-description" className="field bg-white" value={categoryDescription} onChange={(event) => setCategoryDescription(event.target.value)} maxLength={500}/></div><button className="btn-primary self-end" disabled={busy || !categoryName.trim()}><Plus size={16}/>Agregar</button></form>
      <div className="divide-y divide-slate-100">{categories.map((category) => editingCategory?.id === category.id ? <div key={category.id} className="grid gap-3 p-4 md:grid-cols-[1fr_1.5fr_auto_auto]"><input aria-label="Nombre de categoría" className="field" value={editingCategory.name} onChange={(event) => setEditingCategory({...editingCategory, name:event.target.value})}/><input aria-label="Descripción de categoría" className="field" value={editingCategory.description??''} onChange={(event) => setEditingCategory({...editingCategory, description:event.target.value})}/><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={editingCategory.active} onChange={(event) => setEditingCategory({...editingCategory, active:event.target.checked})}/>Activa</label><div className="flex gap-2"><button className="btn-primary" type="button" disabled={busy || !editingCategory.name.trim()} onClick={saveCategory}><Save size={16}/>Guardar</button><button className="btn-secondary px-3" type="button" aria-label="Cancelar edición" onClick={() => setEditingCategory(null)}><X size={16}/></button></div></div> : <div key={category.id} className="flex items-center gap-3 px-5 py-3"><span className={`size-2 rounded-full ${category.active?'bg-emerald-500':'bg-slate-300'}`}/><div className="min-w-0 flex-1"><p className={`text-sm font-semibold ${category.active?'':'text-slate-400'}`}>{category.name}</p>{category.description&&<p className="truncate text-xs text-slate-500">{category.description}</p>}</div><span className="text-xs text-slate-500">{category.active?'Activa':'Inactiva'}</span><button type="button" className="p-2 text-slate-500 hover:text-brand-700" aria-label={`Editar ${category.name}`} onClick={() => setEditingCategory({...category})}><Pencil size={16}/></button></div>)}</div>
    </section>

    <section className="panel overflow-hidden">
      <div className="border-b border-slate-200 p-5"><div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-lg bg-blue-50 text-blue-700"><Ruler size={20}/></span><div><h3 className="font-bold">Unidades de medida</h3><p className="text-sm text-slate-500">Definen cómo contás el stock: bolsitas, unidades, kilos, litros o bidones.</p></div></div></div>
      <form onSubmit={createUnit} className="grid gap-3 border-b border-slate-200 bg-slate-50 p-4 sm:grid-cols-2 lg:grid-cols-[1.2fr_0.8fr_1fr_1.2fr_auto]">
        <div><label className="label" htmlFor="new-unit-name">¿Cómo se llama?</label><input id="new-unit-name" className="field bg-white" value={unitName} onChange={(event) => setUnitName(event.target.value)} placeholder="Ej.: bolsita" maxLength={80} required/></div>
        <div><label className="label" htmlFor="new-unit-abbreviation">Nombre corto</label><input id="new-unit-abbreviation" className="field bg-white" value={unitAbbreviation} onChange={(event) => setUnitAbbreviation(event.target.value)} placeholder="Ej.: bolsa" maxLength={20} required/></div>
        <div><label className="label" htmlFor="new-unit-type">¿Qué mide?</label><select id="new-unit-type" className="field bg-white" value={unitType} onChange={(event) => setUnitType(event.target.value)}><option value="count">Cantidad</option><option value="mass">Peso</option><option value="volume">Volumen</option><option value="custom">Otro</option></select></div>
        <div><label className="label" htmlFor="new-unit-decimals">¿Permite fracciones?</label><select id="new-unit-decimals" className="field bg-white" value={unitDecimals} onChange={(event) => setUnitDecimals(event.target.value)}><option value="0">No, solamente enteros</option><option value="1">Sí, por ejemplo 1,5</option><option value="2">Sí, por ejemplo 1,25</option><option value="3">Sí, por ejemplo 1,250</option></select></div>
        <button className="btn-primary self-end sm:col-span-2 lg:col-span-1" disabled={busy || !unitName.trim() || !unitAbbreviation.trim()}><Plus size={16}/>Agregar</button>
      </form>
      <div className="divide-y divide-slate-100">{units.map((unit) => editingUnit?.id === unit.id ? <div key={unit.id} className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[1.2fr_0.8fr_1fr_1.2fr_auto_auto]"><input aria-label="Nombre de la unidad" className="field" value={editingUnit.name} onChange={(event) => setEditingUnit({...editingUnit, name:event.target.value})}/><input aria-label="Nombre corto de la unidad" className="field" value={editingUnit.abbreviation} onChange={(event) => setEditingUnit({...editingUnit, abbreviation:event.target.value})}/><select aria-label="Qué mide la unidad" className="field" value={editingUnit.unit_type} onChange={(event) => setEditingUnit({...editingUnit, unit_type:event.target.value})}><option value="count">Cantidad</option><option value="mass">Peso</option><option value="volume">Volumen</option><option value="custom">Otro</option></select><select aria-label="Fracciones de la unidad" className="field" value={editingUnit.decimal_places} onChange={(event) => setEditingUnit({...editingUnit, decimal_places:Number(event.target.value)})}><option value="0">Solo enteros</option><option value="1">1 decimal</option><option value="2">2 decimales</option><option value="3">3 decimales</option></select><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={editingUnit.active} onChange={(event) => setEditingUnit({...editingUnit, active:event.target.checked})}/>Activa</label><div className="flex gap-2"><button className="btn-primary" type="button" disabled={busy || !editingUnit.name.trim() || !editingUnit.abbreviation.trim()} onClick={saveUnit}><Save size={16}/>Guardar</button><button className="btn-secondary px-3" type="button" aria-label="Cancelar edición de unidad" onClick={() => setEditingUnit(null)}><X size={16}/></button></div></div> : <div key={unit.id} className="flex items-center gap-3 px-5 py-3"><span className={`size-2 rounded-full ${unit.active?'bg-emerald-500':'bg-slate-300'}`}/><div className="min-w-0 flex-1"><p className={`text-sm font-semibold ${unit.active?'':'text-slate-400'}`}>{unit.name} <span className="font-normal text-slate-500">({unit.abbreviation})</span></p><p className="text-xs text-slate-500">{unit.decimal_places === 0 ? 'Se carga con números enteros' : `Permite hasta ${unit.decimal_places} ${unit.decimal_places === 1 ? 'decimal' : 'decimales'}`}</p></div><span className="text-xs text-slate-500">{unit.active?'Activa':'Inactiva'}</span><button type="button" className="p-2 text-slate-500 hover:text-brand-700" aria-label={`Editar unidad ${unit.name}`} onClick={() => setEditingUnit({...unit})}><Pencil size={16}/></button></div>)}</div>
    </section>

    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900"><strong>Importante:</strong> desactivar una opción evita que se use en operaciones nuevas, pero no modifica los productos ni los movimientos históricos.</div>
  </div>
}
