import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { CustomerMenu } from '@/lib/menu/types'
import { menu } from './fixtures/menu'

type DbError = { code?: string; message: string; details?: string }

const state = vi.hoisted(() => ({
  menu: null as unknown,
  placed: null as unknown,
  placeError: null as DbError | null,
  placeCalls: [] as { fn: string; args: Record<string, unknown> }[],
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string) =>
      fn === 'get_menu_by_qr' ? { data: state.menu, error: null } : { data: null, error: { message: `unexpected ${fn}` } },
  }),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.placeCalls.push({ fn, args })
      return { data: state.placed, error: state.placeError }
    },
  }),
}))

import { placeOrder } from '@/app/t/[qrCode]/order-actions'

const CODE = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001'
const REQUEST = '6f9619ff-8b86-4011-b42d-00c04fc964ff'
const ORDER = '0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'

beforeEach(() => {
  state.menu = structuredClone(menu)
  state.placed = { orderId: ORDER, status: 'placed', duplicate: false }
  state.placeError = null
  state.placeCalls = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('placeOrder', () => {
  it('prices the order from the menu and sends it to place_order', async () => {
    const result = await placeOrder(CODE, REQUEST, [
      { itemId: 'biryani', optionIds: ['large', 'raita'], qty: 2, note: ' no onions ', unitPrice: 1 },
    ])
    expect(result).toEqual({ ok: true, orderId: ORDER })
    expect(state.placeCalls).toEqual([
      {
        fn: 'place_order',
        args: {
          p_code: CODE,
          p_request_id: REQUEST,
          p_lines: [
            {
              itemId: 'biryani',
              nameEn: 'Chicken Biryani',
              nameBn: 'চিকেন বিরিয়ানি',
              unitPrice: 32000,
              qty: 2,
              note: 'no onions',
              options: [
                { id: 'large', nameEn: 'Large', nameBn: 'বড়', priceDelta: 5000 },
                { id: 'raita', nameEn: 'Raita', nameBn: '', priceDelta: 2000 },
              ],
            },
          ],
        },
      },
    ])
  })

  it('refuses lines the menu cannot serve without calling place_order', async () => {
    const result = await placeOrder(CODE, REQUEST, [{ itemId: 'fish', optionIds: [], qty: 1, note: '' }])
    expect(result).toEqual({ ok: false, error: 'lines', problems: [{ key: 'fish||', itemId: 'fish', reason: 'unavailable' }] })
    expect(state.placeCalls).toEqual([])
  })

  it('refuses while ordering is paused', async () => {
    const paused: CustomerMenu = structuredClone(menu)
    paused.restaurant.orderingPaused = true
    state.menu = paused
    expect(await placeOrder(CODE, REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])).toEqual({
      ok: false,
      error: 'paused',
    })
    expect(state.placeCalls).toEqual([])
  })

  it('reports a code that has no menu as inactive', async () => {
    state.menu = null
    expect(await placeOrder(CODE, REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])).toEqual({
      ok: false,
      error: 'inactive',
    })
  })

  it('refuses a malformed request id', async () => {
    expect(await placeOrder(CODE, 'not-a-uuid', [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])).toEqual({
      ok: false,
      error: 'invalid',
    })
    expect(state.placeCalls).toEqual([])
  })

  it('puts a sold-out race inside place_order on the cart line', async () => {
    state.placeError = { code: 'P0001', message: 'item_unavailable', details: 'lassi' }
    expect(await placeOrder(CODE, REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])).toEqual({
      ok: false,
      error: 'lines',
      problems: [{ key: 'lassi||', itemId: 'lassi', reason: 'unavailable' }],
    })
  })

  it('passes rate limits on to the customer', async () => {
    state.placeError = { code: 'P0001', message: 'too_soon' }
    expect(await placeOrder(CODE, REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])).toEqual({
      ok: false,
      error: 'too_soon',
    })
  })

  it('hides unexpected database errors', async () => {
    state.placeError = { code: 'XX000', message: 'connection reset' }
    expect(await placeOrder(CODE, REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])).toEqual({
      ok: false,
      error: 'failed',
    })
    expect(console.error).toHaveBeenCalledWith('place order failed', 'XX000', 'connection reset')
  })
})
