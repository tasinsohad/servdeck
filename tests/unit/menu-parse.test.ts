import { describe, it, expect } from 'vitest'
import { parseCustomerMenu } from '@/lib/menu/parse'
import { menu } from './fixtures/menu'

/** A deep copy of the fixture with one value replaced (or removed when value is undefined). */
function broken(path: (string | number)[], value: unknown): unknown {
  const raw: unknown = structuredClone(menu)
  let node = raw as Record<string | number, unknown>
  for (const key of path.slice(0, -1)) node = node[key] as Record<string | number, unknown>
  const last = path[path.length - 1]
  if (value === undefined) delete node[last]
  else node[last] = value
  return raw
}

describe('parseCustomerMenu', () => {
  it('accepts the menu exactly as get_menu_by_qr returns it', () => {
    expect(parseCustomerMenu(JSON.parse(JSON.stringify(menu)))).toEqual(menu)
  })

  it('returns null when the code has no menu', () => {
    expect(parseCustomerMenu(null)).toBeNull()
  })

  it('drops keys the app does not use', () => {
    const raw = { ...menu, extra: true, restaurant: { ...menu.restaurant, status: 'active' } }
    expect(parseCustomerMenu(raw)).toEqual(menu)
  })

  it.each([
    ['a fractional price', ['categories', 0, 'items', 0, 'price'], 250.5],
    ['a price sent as text', ['categories', 0, 'items', 0, 'price'], '250'],
    ['a negative option price', ['categories', 0, 'items', 0, 'groups', 0, 'options', 1, 'priceDelta'], -100],
    ['a missing availability flag', ['categories', 0, 'items', 0, 'available'], undefined],
  ])('throws on %s', (_name, path, value) => {
    expect(() => parseCustomerMenu(broken(path, value))).toThrow()
  })
})
