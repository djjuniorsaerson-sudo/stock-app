const API = import.meta.env.VITE_API_URL || '/api'

function cookie(name:string) {
  return document.cookie.split('; ').find(v => v.startsWith(`${name}=`))?.split('=').slice(1).join('=')
}

export async function api<T>(path:string, options:RequestInit = {}):Promise<T> {
  const method = options.method ?? 'GET'
  const headers = new Headers(options.headers)
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  if (!['GET','HEAD','OPTIONS'].includes(method.toUpperCase())) {
    const csrf = cookie('stockapp_csrf'); if (csrf) headers.set('X-CSRF-Token', decodeURIComponent(csrf))
  }
  const response = await fetch(`${API}${path}`, { ...options, headers, credentials: 'include' })
  if (!response.ok) {
    let message = `Error ${response.status}`
    try { const data = await response.json(); message = typeof data.detail === 'string' ? data.detail : data.detail?.message ?? message } catch { /* respuesta sin JSON */ }
    throw new Error(message)
  }
  if (response.status === 204) return undefined as T
  return response.json()
}

export const formatQty = (value:string|number, decimals=3) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: decimals }).format(Number(value))
export const formatDate = (value:string|null) => value ? new Intl.DateTimeFormat('es-AR', { dateStyle:'short', timeStyle:'short', timeZone:'America/Buenos_Aires' }).format(new Date(value)) : '—'
export const idempotencyKey = () => crypto.randomUUID()

