import { describe, it, expect } from 'vitest'
import {
  EMPTY_CART,
  MAX_NOTE,
  addLine,
  cartStorageKey,
  lineKey,
  parseCart,
  reconcileCart,
  removeLine,
  serializeCart,
  setLineQty,
  type Cart,
} from '@/lib/menu/cart'
import { MAX_QTY } from '@/lib/menu/pricing'
import { menu } from './fixtures/menu'

const large = { itemId: 'biryani', optionIds: ['large', 'raita'], qty: 1, note: 'no onions' }

describe('cartStorageKey', () => {
  it('keys the cart by QR code', () => {
    expect(cartStorageKey('abc123')).toBe('servdeck:cart:abc123')
  })
})

describe('addLine', () => {
  it('merges the same dish, options (in any order) and note', () => {
    const cart = addLine(addLine(EMPTY_CART, large), { ...large, optionIds: ['raita', 'large'], note: ' no onions ' })
    expect(cart.lines).toEqual([{ ...large, qty: 2 }])
  })

  it('keeps a different note as a separate line', () => {
    const cart = addLine(addLine(EMPTY_CART, large), { ...large, note: 'extra spicy' })
    expect(cart.lines).toHaveLength(2)
  })

  it('caps the quantity', () => {
    const cart = addLine(addLine(EMPTY_CART, { ...large, qty: 15 }), { ...large, qty: 15 })
    expect(cart.lines[0].qty).toBe(MAX_QTY)
  })
})

describe('setLineQty and removeLine', () => {
  it('changes a quantity, and removes the line at 0', () => {
    const cart = addLine(EMPTY_CART, large)
    const key = lineKey(large)
    expect(setLineQty(cart, key, 3).lines[0].qty).toBe(3)
    expect(setLineQty(cart, key, 0).lines).toEqual([])
  })

  it('removes a line', () => {
    const cart = addLine(addLine(EMPTY_CART, large), { itemId: 'lassi', optionIds: [], qty: 1, note: '' })
    expect(removeLine(cart, lineKey(large)).lines.map((l) => l.itemId)).toEqual(['lassi'])
  })
})

describe('serializeCart and parseCart', () => {
  it('round-trips a cart', () => {
    const cart = addLine(EMPTY_CART, large)
    expect(parseCart(serializeCart(cart))).toEqual(cart)
  })

  it.each([null, '', 'not json', '{"version":2,"lines":[]}', '[]'])('returns an empty cart for %s', (raw) => {
    expect(parseCart(raw)).toEqual(EMPTY_CART)
  })

  it('drops malformed lines, clamps quantities and trims long notes', () => {
    const raw = JSON.stringify({
      version: 1,
      lines: [
        { itemId: 'lassi', optionIds: [], qty: 99, note: 'x'.repeat(500) },
        { itemId: 42, optionIds: [], qty: 1, note: '' },
        { itemId: 'biryani', optionIds: ['large'], qty: 0, note: '' },
      ],
    })
    expect(parseCart(raw).lines).toEqual([{ itemId: 'lassi', optionIds: [], qty: MAX_QTY, note: 'x'.repeat(MAX_NOTE) }])
  })
})

describe('reconcileCart', () => {
  it('prices every line from the menu, never from what was stored', () => {
    const stored = JSON.stringify({ version: 1, lines: [{ ...large, qty: 2, unitPrice: 1, lineTotal: 2 }] })
    const result = reconcileCart(parseCart(stored), menu)
    expect(result.lines[0]).toMatchObject({ key: lineKey(large), unitPrice: 32000, lineTotal: 64000 })
    expect(result.lines[0].options.map((o) => o.nameEn)).toEqual(['Large', 'Raita'])
    expect(result.dropped).toBe(0)
  })

  it('drops dishes that vanished or became unavailable, and options that no longer fit', () => {
    const cart: Cart = {
      version: 1,
      lines: [
        { itemId: 'gone', optionIds: [], qty: 1, note: '' },
        { itemId: 'fish', optionIds: [], qty: 1, note: '' },
        { itemId: 'biryani', optionIds: ['large', 'deleted-option'], qty: 1, note: '' },
        { itemId: 'biryani', optionIds: ['raita'], qty: 1, note: '' },
        { itemId: 'lassi', optionIds: [], qty: 1, note: '' },
      ],
    }
    const result = reconcileCart(cart, menu)
    expect(result.dropped).toBe(4)
    expect(result.cart.lines).toEqual([{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])
  })

  it('totals amounts and quantities', () => {
    const cart = addLine(addLine(EMPTY_CART, { ...large, qty: 2 }), { itemId: 'lassi', optionIds: [], qty: 1, note: '' })
    const result = reconcileCart(cart, menu)
    expect(result.total).toBe(64000 + 12000)
    expect(result.count).toBe(3)
  })
})
