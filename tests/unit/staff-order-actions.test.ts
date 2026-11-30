import { describe, it, expect, vi, beforeEach } from 'vitest'

type DbError = { code?: string; message: string; details?: string }

const state = vi.hoisted(() => ({
  role: 'waiter' as 'waiter' | 'manager' | 'kitchen',
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  rpcResult: {} as Record<string, { data: unknown; error: DbError | null }>,
}))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {} }))
vi.mock('next/server', () => ({ after: () => {} }))
vi.mock('@/lib/push/notify', () => ({ notifyOrderReady: async () => {} }))
vi.mock('@/lib/auth/staff', () => ({
  requireStaff: async () => ({
    staffId: 's1',
    restaurantId: '0b0b0b0b-0000-4000-8000-000000000001',
    role: state.role,
    lang: 'en',
  }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      return state.rpcResult[fn] ?? { data: null, error: null }
    },
  }),
}))

import { loadStaffMenu, placeStaffOrder } from '@/app/app/orders/staff-order-actions'
import { closeParcelUnpaid, handOverParcel } from '@/app/app/orders/actions'
import { claimTicket } from '@/app/app/kitchen/actions'
import { GENERIC_ERROR } from '@/lib/actions'
import { CUSTOMER_NAME_MESSAGE, STAFF_ORDER_LINES, STAFF_ORDER_PAUSED } from '@/lib/orders/staff-order'
import { menu } from './fixtures/menu'

const RESTAURANT = '0b0b0b0b-0000-4000-8000-000000000001'
const TABLE = '1c0b2a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'
const TAB = '7c0b2a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'
const REQUEST = '0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'
const ORDER = '2e3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'
const staffMenu = { ...menu, table: null }
const biryani = { itemId: 'biryani', optionIds: ['raita', 'large'], qty: 2, note: ' less spicy ' }
const placed = { orderId: 'o1', orderNo: 12, status: 'placed', sessionId: TAB, duplicate: false }

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

const calls = (fn: string) => state.rpc.filter((call) => call.fn === fn)

beforeEach(() => {
  state.role = 'waiter'
  state.rpc = []
  state.rpcResult = { get_staff_menu: { data: staffMenu, error: null }, place_staff_order: { data: placed, error: null } }
})

describe('placeStaffOrder', () => {
  it('sends dish ids, quantities and notes (never prices) for a table', async () => {
    const result = await placeStaffOrder({ requestId: REQUEST, target: { kind: 'table', tableId: TABLE }, lines: [biryani] })
    expect(result).toEqual({ ok: true, orderId: 'o1', orderNo: 12 })
    expect(calls('get_staff_menu')[0].args).toEqual({ p_restaurant_id: RESTAURANT })
    expect(calls('place_staff_order')[0].args).toEqual({
      p_restaurant_id: RESTAURANT,
      p_request_id: REQUEST,
      p_lines: [{ itemId: 'biryani', optionIds: ['large', 'raita'], qty: 2, note: 'less spicy' }],
      p_table_id: TABLE,
    })
  })

  it('sends an open tab, or a new takeaway with its customer', async () => {
    await placeStaffOrder({ requestId: REQUEST, target: { kind: 'tab', sessionId: TAB }, lines: [biryani] })
    expect(calls('place_staff_order')[0].args.p_session_id).toBe(TAB)
    await placeStaffOrder({
      requestId: REQUEST,
      target: { kind: 'takeaway', customer: { name: ' Rahim ', phone: '', pickupTime: '18:30' } },
      lines: [biryani],
    })
    const args = calls('place_staff_order')[1].args
    expect(args.p_customer_name).toBe('Rahim')
    expect(args.p_pickup_time).toBe('18:30')
    expect('p_customer_phone' in args).toBe(false)
  })

  it('refuses a takeaway without a name before asking the database', async () => {
    const result = await placeStaffOrder({
      requestId: REQUEST,
      target: { kind: 'takeaway', customer: { name: '  ', phone: '', pickupTime: '' } },
      lines: [biryani],
    })
    expect(result).toEqual({ ok: false, error: CUSTOMER_NAME_MESSAGE })
    expect(state.rpc).toEqual([])
  })

  it('refuses a bad request id without any RPC', async () => {
    const result = await placeStaffOrder({ requestId: 'nope', target: { kind: 'table', tableId: TABLE }, lines: [biryani] })
    expect(result).toEqual({ ok: false, error: GENERIC_ERROR })
    expect(state.rpc).toEqual([])
  })

  it('says ordering is paused, like the guest menu', async () => {
    state.rpcResult.get_staff_menu = { data: { ...staffMenu, restaurant: { ...staffMenu.restaurant, orderingPaused: true } }, error: null }
    const result = await placeStaffOrder({ requestId: REQUEST, target: { kind: 'table', tableId: TABLE }, lines: [biryani] })
    expect(result).toEqual({ ok: false, error: STAFF_ORDER_PAUSED })
    expect(calls('place_staff_order')).toEqual([])
  })

  it('names the lines that cannot be ordered (shared rules) without placing anything', async () => {
    const result = await placeStaffOrder({
      requestId: REQUEST,
      target: { kind: 'table', tableId: TABLE },
      lines: [{ itemId: 'fish', optionIds: [], qty: 1, note: '' }],
    })
    expect(result).toMatchObject({ ok: false, error: STAFF_ORDER_LINES, problems: [{ itemId: 'fish', reason: 'unavailable' }] })
    expect(calls('place_staff_order')).toEqual([])
  })

  it('maps the database refusals', async () => {
    const target = { kind: 'tab' as const, sessionId: TAB }
    state.rpcResult.place_staff_order = { data: null, error: { message: 'item_unavailable', details: 'biryani' } }
    expect(await placeStaffOrder({ requestId: REQUEST, target, lines: [biryani] })).toMatchObject({
      error: STAFF_ORDER_LINES,
      problems: [{ itemId: 'biryani', reason: 'unavailable' }],
    })
    state.rpcResult.place_staff_order = { data: null, error: { message: 'item_options_changed', details: 'biryani' } }
    expect(await placeStaffOrder({ requestId: REQUEST, target, lines: [biryani] })).toMatchObject({
      problems: [{ itemId: 'biryani', reason: 'options' }],
    })
    state.rpcResult.place_staff_order = { data: null, error: { message: 'already_paid', details: '4' } }
    expect(await placeStaffOrder({ requestId: REQUEST, target, lines: [biryani] })).toEqual({
      ok: false,
      error: 'Already paid as bill #4',
    })
    state.rpcResult.place_staff_order = { data: null, error: { message: 'ordering_paused' } }
    expect(await placeStaffOrder({ requestId: REQUEST, target, lines: [biryani] })).toEqual({ ok: false, error: STAFF_ORDER_PAUSED })
    state.rpcResult.place_staff_order = { data: null, error: { message: 'table_inactive' } }
    expect(await placeStaffOrder({ requestId: REQUEST, target, lines: [biryani] })).toEqual({
      ok: false,
      error: 'This table is turned off. Turn it on in Tables to take its orders.',
    })
  })
})

describe('loadStaffMenu', () => {
  it('reads the restaurant menu for the picker', async () => {
    const result = await loadStaffMenu()
    expect(result.ok && result.menu.categories.length).toBe(2)
  })
})

describe('parcels', () => {
  it('hands a parcel over', async () => {
    expect(await handOverParcel(TAB, {}, form({}))).toEqual({})
    expect(calls('hand_over_parcel')[0].args).toEqual({ p_session_id: TAB })
  })
  it('only a manager closes a parcel with something to pay, with a reason', async () => {
    expect(await closeParcelUnpaid(TAB, {}, form({ reason: 'Never came' }))).toEqual({
      error: 'Only a manager can close a parcel without payment',
    })
    expect(calls('close_parcel_unpaid')).toEqual([])
    state.role = 'manager'
    expect(await closeParcelUnpaid(TAB, {}, form({ reason: '  Never came ' }))).toEqual({})
    expect(calls('close_parcel_unpaid')[0].args).toEqual({ p_session_id: TAB, p_reason: 'Never came' })
  })
})

describe('claimTicket', () => {
  it('tells the station whether to print', async () => {
    state.rpcResult.claim_kitchen_ticket = { data: true, error: null }
    expect(await claimTicket(ORDER, 'station-1')).toEqual({ ok: true, print: true })
    expect(calls('claim_kitchen_ticket')[0].args).toEqual({ p_order_id: ORDER, p_device_id: 'station-1' })
    state.rpcResult.claim_kitchen_ticket = { data: false, error: null }
    expect(await claimTicket(ORDER, 'station-1')).toEqual({ ok: true, print: false })
  })
  it('refuses a bad device id without asking the database', async () => {
    expect(await claimTicket(ORDER, '')).toEqual({ ok: false, error: GENERIC_ERROR })
    expect(calls('claim_kitchen_ticket')).toEqual([])
  })
})
