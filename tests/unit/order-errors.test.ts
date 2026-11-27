import { describe, it, expect } from 'vitest'
import { placeOrderRpcFailure, staffOrderError } from '@/lib/orders/errors'
import type { BuiltLine } from '@/lib/orders/build'

const lines: BuiltLine[] = [
  {
    key: 'lassi||',
    lineTotal: 12000,
    payload: { itemId: 'lassi', nameEn: 'Mango Lassi', nameBn: '', unitPrice: 12000, qty: 1, note: '', options: [] },
  },
  {
    key: 'biryani|large|',
    lineTotal: 30000,
    payload: { itemId: 'biryani', nameEn: 'Chicken Biryani', nameBn: '', unitPrice: 30000, qty: 1, note: '', options: [] },
  },
]

describe('placeOrderRpcFailure', () => {
  it.each([
    ['table_inactive', 'inactive'],
    ['ordering_paused', 'paused'],
    ['too_soon', 'too_soon'],
    ['rate_limited', 'rate_limited'],
    ['invalid_lines', 'invalid'],
    ['request_conflict', 'invalid'],
  ])('%s → %s', (message, error) => {
    expect(placeOrderRpcFailure({ code: 'P0001', message }, lines)).toEqual({ error })
  })

  it('puts a sold-out race inside place_order on the lines of that dish', () => {
    expect(placeOrderRpcFailure({ code: 'P0001', message: 'item_unavailable', details: 'lassi' }, lines)).toEqual({
      error: 'lines',
      problems: [{ key: 'lassi||', itemId: 'lassi', reason: 'unavailable' }],
    })
  })

  it('returns null for anything unexpected, so it gets logged', () => {
    expect(placeOrderRpcFailure({ code: '57014', message: 'canceling statement due to statement timeout' }, lines)).toBeNull()
    expect(placeOrderRpcFailure({ message: 'toString' }, lines)).toBeNull()
  })
})

describe('staffOrderError', () => {
  it.each([
    ['wrong_status', 'Someone already updated this order. The board now shows its latest state.'],
    ['tab_has_active_orders', 'Serve or reject every order before closing the table.'],
    ['not_allowed', "Your role can't do that."],
  ])('explains %s', (message, text) => {
    expect(staffOrderError({ code: 'P0001', message })).toBe(text)
  })

  it('returns null for unknown errors, so they get logged', () => {
    expect(staffOrderError({ message: 'constructor' })).toBeNull()
  })
})

describe('staffOrderError for help calls, push and closing', () => {
  it.each([
    'call_not_found',
    'call_not_open',
    'call_not_claimed',
    'call_not_yours',
    'call_finished',
    'tab_nothing_to_pay',
    'tab_has_payable_orders',
    'invalid_on_shift',
    'invalid_subscription',
  ])('explains %s', (message) => {
    const text = staffOrderError({ code: 'P0001', message })
    expect(text).toEqual(expect.any(String))
    expect(text).not.toBe(message)
  })
})

describe('staffOrderError for a frozen restaurant', () => {
  it('explains restaurant_inactive', () => {
    expect(staffOrderError({ code: '42501', message: 'restaurant_inactive' })).toBe(
      "This restaurant's account is suspended. Ask the owner to contact Servdeck support.",
    )
  })
})
