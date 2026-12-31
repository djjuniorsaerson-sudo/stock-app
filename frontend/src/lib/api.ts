const API = import.meta.env.VITE_API_URL || '/api'

function cookie(name:string) {
  return document.cookie.split('; ').find(v => v.startsWith(`${name}=`))?.split('=').slice(1).join('=')
}

export async function api<T>(path:string, options:RequestInit = {}):Promise<T> {
  const method = options.method ?? 'GET'
  const headers = new Headers(options.headers)
  const locationId = localStorage.getItem('stockapp-location-id')
  if (locationId) headers.set('X-Location-ID', locationId)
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
export const idempotencyKey = () => {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID()

  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16))
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  }

  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
}

