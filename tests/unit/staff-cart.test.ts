import { describe, it, expect } from 'vitest'
import { buildOrder, rpcLines } from '@/lib/orders/build'
import { addLine, emptyCart, reconcileCart } from '@/lib/menu/cart'
import { parseCustomerMenu } from '@/lib/menu/parse'
import type { CustomerMenu } from '@/lib/menu/types'
import { menu } from './fixtures/menu'

// The staff picker's menu (and the counter QR's) is the guest menu with no table.
const staffMenu: CustomerMenu = { ...menu, table: null }

describe('the staff cart is the guest cart, with the same rules', () => {
  it('reads a menu with no table', () => {
    expect(parseCustomerMenu(JSON.parse(JSON.stringify(staffMenu)))?.table).toBeNull()
  })
  it('prices a staff cart exactly like a guest cart', () => {
    const cart = addLine(addLine(emptyCart(), { itemId: 'biryani', optionIds: ['large'], qty: 2, note: '' }), {
      itemId: 'lassi',
      optionIds: [],
      qty: 1,
      note: '',
    })
    expect(reconcileCart(cart, staffMenu).total).toBe(72000)
    expect(reconcileCart(cart, staffMenu).total).toBe(reconcileCart(cart, menu).total)
  })
  it('refuses a sold-out dish and a missing required size, line by line', () => {
    const result = buildOrder(staffMenu, [
      { itemId: 'fish', optionIds: [], qty: 1, note: '' },
      { itemId: 'biryani', optionIds: [], qty: 1, note: '' },
    ])
    if (result.ok || result.reason !== 'lines') throw new Error('expected line problems')
    expect(result.problems.map((problem) => [problem.itemId, problem.reason])).toEqual([
      ['fish', 'unavailable'],
      ['biryani', 'options'],
    ])
  })
  it('sends the database ids, quantities and notes, never prices', () => {
    const result = buildOrder(staffMenu, [{ itemId: 'biryani', optionIds: ['raita', 'large'], qty: 2, note: ' less spicy ' }])
    if (!result.ok) throw new Error('expected the order to build')
    expect(rpcLines(result.lines)).toEqual([{ itemId: 'biryani', optionIds: ['large', 'raita'], qty: 2, note: 'less spicy' }])
  })
})
