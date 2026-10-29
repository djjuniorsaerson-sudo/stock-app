export function Status({value}:{value:string}) {
  const colors = value==='Normal' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : value==='Stock bajo' ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-red-50 text-red-700 border-red-200'
  return <span className={`inline-flex rounded-md border px-2 py-1 text-xs font-semibold ${colors}`}>{value}</span>
}

