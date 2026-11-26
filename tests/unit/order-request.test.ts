import { describe, it, expect } from 'vitest'
import { newRequestId, pendingRequestKey, requestIdFor } from '@/lib/orders/request'

const ID = '6f9619ff-8b86-4011-b42d-00c04fc964ff'

describe('requestIdFor', () => {
  it('reuses the stored id while the cart is unchanged, so a retry cannot order twice', () => {
    const stored = JSON.stringify({ cart: 'cart-a', requestId: ID })
    expect(requestIdFor(stored, 'cart-a', () => 'new')).toEqual({ cart: 'cart-a', requestId: ID })
  })

  it('starts a new request when the cart changed', () => {
    const stored = JSON.stringify({ cart: 'cart-a', requestId: ID })
    expect(requestIdFor(stored, 'cart-b', () => 'new')).toEqual({ cart: 'cart-b', requestId: 'new' })
  })

  it.each([null, '', 'not json', '{"cart":"cart-a","requestId":"nope"}'])('starts a new request when storage holds %j', (stored) => {
    expect(requestIdFor(stored, 'cart-a', () => 'new')).toEqual({ cart: 'cart-a', requestId: 'new' })
  })
})

describe('newRequestId', () => {
  it('returns RFC 4122 version 4 UUIDs', () => {
    expect(newRequestId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })

  it('returns a different id each time', () => {
    expect(new Set(Array.from({ length: 50 }, () => newRequestId())).size).toBe(50)
  })
})

describe('pendingRequestKey', () => {
  it('keys the pending request by table code', () => {
    expect(pendingRequestKey('abc')).toBe('servdeck:order-request:abc')
  })
})
