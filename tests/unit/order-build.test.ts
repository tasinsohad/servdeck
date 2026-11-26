import { describe, it, expect } from 'vitest'
import { buildOrder } from '@/lib/orders/build'
import { optionSnapshotSchema } from '@/lib/orders/schemas'
import { reconcileCart, type Cart } from '@/lib/menu/cart'
import type { CustomerMenu, MenuItem } from '@/lib/menu/types'
import { lassi, menu } from './fixtures/menu'

const line = (itemId: string, optionIds: string[] = [], qty = 1, note = '') => ({ itemId, optionIds, qty, note })

describe('buildOrder', () => {
  it('prices every line from the menu and ignores prices sent by the browser', () => {
    const result = buildOrder(menu, [{ ...line('biryani', ['large', 'raita'], 2), unitPrice: 1 }, line('lassi')])
    if (!result.ok) throw new Error('expected the order to build')
    // (250 + 50 + 20) × 2 = 640, plus 120
    expect(result.total).toBe(76000)
    expect(result.lines.map((l) => [l.payload.unitPrice, l.payload.qty, l.lineTotal])).toEqual([
      [32000, 2, 64000],
      [12000, 1, 12000],
    ])
  })

  it('snapshots names and options in menu order and cleans the note', () => {
    const result = buildOrder(menu, [line('biryani', ['raita', 'large'], 1, '  no onions  ')])
    if (!result.ok) throw new Error('expected the order to build')
    expect(result.lines[0].payload).toEqual({
      itemId: 'biryani',
      nameEn: 'Chicken Biryani',
      nameBn: 'চিকেন বিরিয়ানি',
      unitPrice: 32000,
      qty: 1,
      note: 'no onions',
      options: [
        { id: 'large', nameEn: 'Large', nameBn: 'বড়', priceDelta: 5000 },
        { id: 'raita', nameEn: 'Raita', nameBn: '', priceDelta: 2000 },
      ],
    })
  })

  it('merges duplicate lines (same dish, options in any order, same note)', () => {
    const result = buildOrder(menu, [line('biryani', ['large', 'raita'], 1, 'x'), line('biryani', ['raita', 'large'], 2, ' x ')])
    if (!result.ok) throw new Error('expected the order to build')
    expect(result.lines).toHaveLength(1)
    expect(result.lines[0].payload.qty).toBe(3)
    expect(result.total).toBe(96000)
  })

  it('rejects with a reason for every line it cannot serve, never dropping one silently', () => {
    const result = buildOrder(menu, [
      line('lassi'),
      line('gone-dish'),
      line('fish'),
      line('biryani'),
      line('biryani', ['regular'], 21),
      line('biryani', ['large', 'regular']),
    ])
    expect(result).toEqual({
      ok: false,
      reason: 'lines',
      problems: [
        { key: 'gone-dish||', itemId: 'gone-dish', reason: 'gone' },
        { key: 'fish||', itemId: 'fish', reason: 'unavailable' },
        { key: 'biryani||', itemId: 'biryani', reason: 'options' },
        { key: 'biryani|regular|', itemId: 'biryani', reason: 'quantity' },
        { key: 'biryani|large,regular|', itemId: 'biryani', reason: 'options' },
      ],
    })
  })

  it('treats a dish no selection can satisfy as unavailable', () => {
    const flavoured: MenuItem = {
      ...lassi,
      groups: [
        {
          id: 'flavour',
          nameEn: 'Flavour',
          nameBn: '',
          minSelect: 2,
          maxSelect: 2,
          options: [{ id: 'mango', nameEn: 'Mango', nameBn: '', priceDelta: 0 }],
        },
      ],
    }
    const drinks: CustomerMenu = { ...menu, categories: [{ id: 'drinks', nameEn: 'Drinks', nameBn: '', items: [flavoured] }] }
    expect(buildOrder(drinks, [line('lassi', ['mango'])])).toEqual({
      ok: false,
      reason: 'lines',
      problems: [{ key: 'lassi|mango|', itemId: 'lassi', reason: 'unavailable' }],
    })
  })

  it.each([1.5, 0])('rejects a quantity of %s', (qty) => {
    expect(buildOrder(menu, [line('lassi', [], qty)])).toEqual({
      ok: false,
      reason: 'lines',
      problems: [{ key: 'lassi||', itemId: 'lassi', reason: 'quantity' }],
    })
  })

  it('rejects merged quantities above the limit', () => {
    expect(buildOrder(menu, [line('lassi', [], 15), line('lassi', [], 10)])).toEqual({
      ok: false,
      reason: 'lines',
      problems: [{ key: 'lassi||', itemId: 'lassi', reason: 'quantity' }],
    })
  })

  it.each([
    ['fractional halves', [0.5, 0.5]],
    ['a zero line', [0, 2]],
    ['a negative line', [-1, 2]],
  ])('flags a key when one of its submitted lines has a bad quantity (%s)', (_name, qtys) => {
    expect(buildOrder(menu, qtys.map((qty) => line('lassi', [], qty)))).toEqual({
      ok: false,
      reason: 'lines',
      problems: [{ key: 'lassi||', itemId: 'lassi', reason: 'quantity' }],
    })
  })

  it.each([
    ['a non-list', { lines: [] }],
    ['an empty order', []],
    ['more than 50 lines', Array.from({ length: 51 }, (_, i) => line(`dish-${i}`))],
    ['a malformed line', [{ itemId: 7, optionIds: [], qty: 1, note: '' }]],
  ])('refuses %s', (_name, input) => {
    expect(buildOrder(menu, input)).toEqual({ ok: false, reason: 'invalid' })
  })

  it('uses the cart line keys, so a problem lands on the right cart line', () => {
    const cart: Cart = { version: 1, lines: [line('biryani', ['raita', 'large'], 1, 'spicy')] }
    const [priced] = reconcileCart(cart, menu).lines
    const soldOut: CustomerMenu = {
      ...menu,
      categories: menu.categories.map((category) => ({
        ...category,
        items: category.items.map((item) => (item.id === 'biryani' ? { ...item, available: false } : item)),
      })),
    }
    expect(buildOrder(soldOut, cart.lines)).toEqual({
      ok: false,
      reason: 'lines',
      problems: [{ key: priced.key, itemId: 'biryani', reason: 'unavailable' }],
    })
  })

  it('writes every option snapshot in the shape optionSnapshotSchema reads back', () => {
    const result = buildOrder(menu, [line('biryani', ['large', 'raita'], 1), line('lassi')])
    if (!result.ok) throw new Error('expected the order to build')
    for (const built of result.lines) {
      for (const option of built.payload.options) {
        expect(optionSnapshotSchema.parse(option)).toEqual(option)
      }
    }
    expect(result.lines[0].payload.options.map((option) => option.nameBn)).toEqual(['বড়', ''])
  })
})
