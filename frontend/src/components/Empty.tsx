import { PackageOpen } from 'lucide-react'
export function Empty({title='No hay datos',description='Los registros aparecerán aquí.'}:{title?:string;description?:string}) {
  return <div className="flex min-h-48 flex-col items-center justify-center px-6 py-10 text-center"><PackageOpen className="mb-3 text-slate-400" size={28}/><p className="font-semibold text-slate-700">{title}</p><p className="mt-1 text-sm text-slate-500">{description}</p></div>
}

