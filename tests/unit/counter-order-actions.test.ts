import { describe, it, expect, vi, beforeEach } from 'vitest'

type DbError = { code?: string; message: string; details?: string }

const state = vi.hoisted(() => ({
  cookieValue: undefined as string | undefined,
  setCookies: [] as { name: string; value: string }[],
  rpc: [] as { client: 'public' | 'admin'; fn: string; args: Record<string, unknown> }[],
  rpcResult: {} as Record<string, { data: unknown; error: DbError | null }>,
  notified: [] as string[],
}))

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (name === 'servdeck_counter_device' && state.cookieValue ? { value: state.cookieValue } : undefined),
    set: (name: string, value: string) => {
      state.setCookies.push({ name, value })
      state.cookieValue = value
    },
  }),
}))
vi.mock('next/server', () => ({ after: (fn: () => void) => fn() }))
vi.mock('@/lib/push/notify', () => ({
  notifyPendingOrder: async (orderId: string) => {
    state.notified.push(orderId)
  },
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ client: 'public', fn, args })
      return state.rpcResult[fn] ?? { data: null, error: null }
    },
  }),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ client: 'admin', fn, args })
      return state.rpcResult[fn] ?? { data: null, error: null }
    },
  }),
}))

import { fetchParcel, placeCounterOrder } from '@/app/t/[qrCode]/counter-actions'
import { menu } from './fixtures/menu'

const CODE = 'a'.repeat(32)
const REQ = '0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'
const DEV = '1d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'
const TOK = '2d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'
const counterMenu = { ...menu, table: null }
const biryani = { itemId: 'biryani', optionIds: ['large'], qty: 1, note: '' }

beforeEach(() => {
  state.cookieValue = DEV
  state.setCookies = []
  state.rpc = []
  state.notified = []
  state.rpcResult = {
    get_menu_by_counter_qr: { data: counterMenu, error: null },
    place_takeaway_order: {
      data: { orderId: 'o1', orderNo: 9, status: 'placed', duplicate: false, parcelNo: 4, token: TOK },
      error: null,
    },
  }
})

describe('placeCounterOrder', () => {
  it('validates customer name and optional phone before RPCs', async () => {
    expect(await placeCounterOrder(CODE, REQ, { name: '  ', phone: '' }, [biryani])).toEqual({
      ok: false,
      error: 'customer_name',
    })
    expect(await placeCounterOrder(CODE, REQ, { name: 'Karim', phone: 'abc' }, [biryani])).toEqual({
      ok: false,
      error: 'customer_phone',
    })
    expect(state.rpc).toEqual([])
  })

  it('sets a device cookie when missing and places the takeaway parcel via service role', async () => {
    state.cookieValue = undefined
    const res = await placeCounterOrder(CODE, REQ, { name: ' Karim ', phone: '01712345678' }, [biryani])
    expect(res).toEqual({ ok: true, orderId: 'o1', parcelNo: 4, token: TOK })
    expect(state.setCookies).toHaveLength(1)
    const call = state.rpc.find((r) => r.fn === 'place_takeaway_order')
    expect(call?.client).toBe('admin')
    expect(call?.args.p_name).toBe('Karim')
    expect(call?.args.p_lines).toEqual([{ itemId: 'biryani', optionIds: ['large'], qty: 1, note: '' }])
  })

  it('maps rate limiting and sends push when confirm_first_order is enabled', async () => {
    state.rpcResult.place_takeaway_order = {
      data: { orderId: 'o2', orderNo: 10, status: 'pending_confirm', duplicate: false, parcelNo: 5, token: TOK },
      error: null,
    }
    await placeCounterOrder(CODE, REQ, { name: 'Nila', phone: '' }, [biryani])
    expect(state.notified).toEqual(['o2'])

    state.rpcResult.place_takeaway_order = { data: null, error: { message: 'too_soon' } }
    expect(await placeCounterOrder(CODE, REQ, { name: 'Nila', phone: '' }, [biryani])).toEqual({
      ok: false,
      error: 'too_soon',
    })
  })
})

describe('fetchParcel', () => {
  it('returns not_found for invalid token or null RPC result', async () => {
    expect(await fetchParcel('not-a-uuid')).toEqual({ ok: false, reason: 'not_found' })
    state.rpcResult.get_parcel_by_token = { data: null, error: null }
    expect(await fetchParcel(TOK)).toEqual({ ok: false, reason: 'not_found' })
  })

  it('parses a valid parcel snapshot', async () => {
    state.rpcResult.get_parcel_by_token = {
      data: {
        now: '2026-12-04T08:00:00+00:00',
        restaurant: { name: 'Spice Garden', logoPath: null },
        parcel: {
          no: 4,
          customerName: 'Karim',
          status: 'open',
          paid: false,
          handedOverAt: null,
          openedAt: '2026-12-04T07:55:00+00:00',
          orders: [],
        },
      },
      error: null,
    }
    const res = await fetchParcel(TOK)
    expect(res.ok && res.snapshot.parcel.no).toBe(4)
  })
})
