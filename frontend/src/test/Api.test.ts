import { afterEach, describe, expect, it, vi } from 'vitest'
import { idempotencyKey } from '../lib/api'

describe('idempotencyKey', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('genera identificadores únicos compatibles con el navegador', () => {
    const first = idempotencyKey()
    const second = idempotencyKey()
    expect(first).toMatch(/^[a-zA-Z0-9-]+$/)
    expect(second).not.toBe(first)
  })

  it('funciona cuando randomUUID no está disponible por usar HTTP', () => {
    const getRandomValues = globalThis.crypto.getRandomValues.bind(globalThis.crypto)
    vi.stubGlobal('crypto', { getRandomValues })
    expect(idempotencyKey()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
})
