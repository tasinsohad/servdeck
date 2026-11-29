import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { CustomerMenu } from '@/lib/menu/types'
import { menu } from './fixtures/menu'

type DbError = { code?: string; message: string; details?: string }

const state = vi.hoisted(() => ({
  menu: null as unknown,
  placed: null as unknown,
  placeError: null as DbError | null,
  /** place_order() with no lines (the retry probe). */
  probe: null as unknown,
  probeError: null as DbError | null,
  tab: null as unknown,
  tabError: null as DbError | null,
  placeCalls: [] as { fn: string; args: Record<string, unknown> }[],
  after: [] as (() => unknown)[],
  pushed: [] as string[],
}))

vi.mock('next/server', () => ({
  after: (task: () => unknown) => {
    state.after.push(task)
  },
}))

vi.mock('@/lib/push/notify', () => ({
  notifyPendingOrder: async (orderId: string) => {
    state.pushed.push(orderId)
  },
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string) => {
      if (fn === 'get_menu_by_qr') return { data: state.menu, error: null }
      if (fn === 'get_tab_by_qr') return { data: state.tab, error: state.tabError }
      if (fn === 'get_bill_by_qr') return { data: null, error: null }
      return { data: null, error: { message: `unexpected ${fn}` } }
    },
  }),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.placeCalls.push({ fn, args })
      if (Array.isArray(args.p_lines) && args.p_lines.length === 0) return { data: state.probe, error: state.probeError }
      return { data: state.placed, error: state.placeError }
    },
  }),
}))

import { placeOrder, fetchTab } from '@/app/t/[qrCode]/order-actions'

const CODE = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001'
const REQUEST = '6f9619ff-8b86-4011-b42d-00c04fc964ff'
const ORDER = '0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'

beforeEach(() => {
  state.menu = structuredClone(menu)
  state.placed = { orderId: ORDER, orderNo: 1, status: 'placed', duplicate: false }
  state.placeError = null
  state.placeCalls = []
  state.probe = null
  state.probeError = { code: '22023', message: 'invalid_lines' }
  state.tab = null
  state.tabError = null
  state.after = []
  state.pushed = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('placeOrder', () => {
  it('treats an over-long code as inactive without placing anything', async () => {
    expect(await placeOrder('a'.repeat(65), REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])).toEqual({
      ok: false,
      error: 'inactive',
    })
    expect(state.placeCalls).toEqual([])
  })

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
    // only the retry probe (no lines) reached place_order
    expect(state.placeCalls.map((c) => c.args.p_lines)).toEqual([[]])
  })

  it('refuses while ordering is paused', async () => {
    const paused: CustomerMenu = structuredClone(menu)
    paused.restaurant.orderingPaused = true
    state.menu = paused
    expect(await placeOrder(CODE, REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])).toEqual({
      ok: false,
      error: 'paused',
    })
    expect(state.placeCalls.every((c) => (c.args.p_lines as unknown[]).length === 0)).toBe(true)
  })

  it('returns the existing order when a lost-response retry meets a dish that has since sold out', async () => {
    state.probeError = null
    state.probe = { orderId: ORDER, orderNo: 1, status: 'placed', duplicate: true }
    expect(await placeOrder(CODE, REQUEST, [{ itemId: 'fish', optionIds: [], qty: 1, note: '' }])).toEqual({
      ok: true,
      orderId: ORDER,
    })
  })

  it('returns the existing order when a lost-response retry meets a pause', async () => {
    const paused: CustomerMenu = structuredClone(menu)
    paused.restaurant.orderingPaused = true
    state.menu = paused
    state.probeError = null
    state.probe = { orderId: ORDER, orderNo: 1, status: 'placed', duplicate: true }
    expect(await placeOrder(CODE, REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])).toEqual({
      ok: true,
      orderId: ORDER,
    })
  })

  it('still refuses a new request with an unorderable cart', async () => {
    state.probeError = null
    state.probe = null
    const result = await placeOrder(CODE, REQUEST, [{ itemId: 'fish', optionIds: [], qty: 1, note: '' }])
    expect(result).toMatchObject({ ok: false, error: 'lines' })
    state.probeError = { code: 'P0001', message: 'ordering_paused' }
    expect(await placeOrder(CODE, REQUEST, [{ itemId: 'fish', optionIds: [], qty: 1, note: '' }])).toMatchObject({
      ok: false,
      error: 'lines',
    })
  })

  it('refuses malformed lines as invalid', async () => {
    expect(await placeOrder(CODE, REQUEST, 'nope')).toEqual({ ok: false, error: 'invalid' })
    expect(await placeOrder(CODE, REQUEST, [])).toEqual({ ok: false, error: 'invalid' })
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

  it('asks the waiters on shift to confirm a new table once the response has gone out', async () => {
    state.placed = { orderId: ORDER, orderNo: 1, status: 'pending_confirm', duplicate: false }
    expect(await placeOrder(CODE, REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])).toEqual({
      ok: true,
      orderId: ORDER,
    })
    expect(state.pushed).toEqual([])
    expect(state.after).toHaveLength(1)
    await state.after[0]()
    expect(state.pushed).toEqual([ORDER])
  })

  it('does not push a placed order or a retried one', async () => {
    await placeOrder(CODE, REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])
    state.placed = { orderId: ORDER, orderNo: 1, status: 'pending_confirm', duplicate: true }
    await placeOrder(CODE, REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])
    expect(state.after).toEqual([])
  })

  it('logs a request id already used at another table during the retry probe', async () => {
    state.probeError = { code: 'P0001', message: 'request_conflict' }
    const result = await placeOrder(CODE, REQUEST, [{ itemId: 'fish', optionIds: [], qty: 1, note: '' }])
    expect(result).toMatchObject({ ok: false, error: 'lines' })
    expect(console.error).toHaveBeenCalledWith('order retry probe failed', 'P0001', 'request_conflict')
  })

  it('logs an unexpected retry-probe failure, not the usual refusals', async () => {
    await placeOrder(CODE, REQUEST, [{ itemId: 'fish', optionIds: [], qty: 1, note: '' }])
    expect(console.error).not.toHaveBeenCalled()
    state.probeError = { code: 'XX000', message: 'connection reset' }
    await placeOrder(CODE, REQUEST, [{ itemId: 'fish', optionIds: [], qty: 1, note: '' }])
    expect(console.error).toHaveBeenCalledWith('order retry probe failed', 'XX000', 'connection reset')
  })
})

describe('fetchTab', () => {
  it('returns the snapshot', async () => {
    state.tab = { now: '2026-01-01T00:00:00Z', tab: null }
    expect(await fetchTab(CODE)).toEqual({ ok: true, snapshot: { now: '2026-01-01T00:00:00Z', tab: null, bill: null } })
  })

  it('reports an unknown or disabled code as inactive', async () => {
    state.tab = null
    expect(await fetchTab(CODE)).toEqual({ ok: false, reason: 'inactive' })
  })

  it('reports an over-long code as inactive', async () => {
    expect(await fetchTab('a'.repeat(65))).toEqual({ ok: false, reason: 'inactive' })
  })

  it('hides a failed read', async () => {
    state.tabError = { message: 'boom' }
    expect(await fetchTab(CODE)).toEqual({ ok: false, reason: 'failed' })
    expect(console.error).toHaveBeenCalled()
  })
})
