import { describe, it, expect } from 'vitest'
import {
  EMPTY_CART,
  MAX_NOTE,
  addLine,
  cartStorageKey,
  cleanNote,
  emptyCart,
  lineKey,
  parseCart,
  reconcileCart,
  removeLine,
  serializeCart,
  setLineQty,
  type Cart,
} from '@/lib/menu/cart'
import { MAX_QTY } from '@/lib/menu/pricing'
import { biryani, lassi, menu } from './fixtures/menu'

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

  it('drops dishes whose option rules can never be satisfied', () => {
    const impossible = { ...lassi, id: 'impossible', groups: [{ ...biryani.groups[0], id: 'g', minSelect: 3, maxSelect: 3 }] }
    const broken = { ...menu, categories: [{ id: 'x', nameEn: 'X', nameBn: '', items: [impossible, lassi] }] }
    const cart: Cart = {
      version: 1,
      lines: [
        { itemId: 'impossible', optionIds: [], qty: 1, note: '' },
        { itemId: 'lassi', optionIds: [], qty: 1, note: '' },
      ],
    }
    const result = reconcileCart(cart, broken)
    expect(result.dropped).toBe(1)
    expect(result.cart.lines.map((l) => l.itemId)).toEqual(['lassi'])
  })

  it('totals amounts and quantities', () => {
    const cart = addLine(addLine(EMPTY_CART, { ...large, qty: 2 }), { itemId: 'lassi', optionIds: [], qty: 1, note: '' })
    const result = reconcileCart(cart, menu)
    expect(result.total).toBe(64000 + 12000)
    expect(result.count).toBe(3)
  })

  it('does not throw on a non-finite stored quantity', () => {
    const stored: Cart = { version: 1, lines: [{ itemId: 'lassi', optionIds: [], qty: NaN, note: '' }] }
    expect(() => reconcileCart(stored, menu)).not.toThrow()
    expect(reconcileCart(stored, menu).lines[0].lineTotal).toBe(12000)
  })
})

describe('review hardening', () => {
  it.each([NaN, Infinity])('gives a valid quantity for %s in addLine and setLineQty', (qty) => {
    expect(addLine(EMPTY_CART, { ...large, qty }).lines[0].qty).toBe(1)
    expect(setLineQty(addLine(EMPTY_CART, large), lineKey(large), qty).lines[0].qty).toBe(1)
  })

  it('counts code points when truncating notes and never leaves a lone surrogate', () => {
    const kept = 'a'.repeat(139) + '😀'
    const cleaned = cleanNote(kept)
    expect(cleaned).toBe(kept)
    expect(Array.from(cleaned).length).toBeLessThanOrEqual(MAX_NOTE)
    expect(() => encodeURIComponent(cleaned)).not.toThrow()

    const dropped = cleanNote('a'.repeat(140) + '😀')
    expect(dropped).toBe('a'.repeat(140))
    expect(() => encodeURIComponent(dropped)).not.toThrow()
  })

  it('never hands out a shared mutable empty cart', () => {
    expect(Object.isFrozen(EMPTY_CART)).toBe(true)
    const first = parseCart(null)
    expect(first).not.toBe(parseCart(null))
    expect(emptyCart()).not.toBe(emptyCart())
    first.lines.push({ itemId: 'x', optionIds: [], qty: 1, note: '' })
    expect(parseCart(null).lines).toEqual([])
  })

  it('ignores __proto__ keys in a stored cart', () => {
    const raw =
      '{"version":1,"__proto__":{"polluted":true},"lines":[{"itemId":"lassi","optionIds":[],"qty":1,"note":"","__proto__":{"polluted":true}}]}'
    const cart = parseCart(raw)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(Object.keys(cart).sort()).toEqual(['lines', 'version'])
    expect(Object.keys(cart.lines[0]).sort()).toEqual(['itemId', 'note', 'optionIds', 'qty'])
  })
})
