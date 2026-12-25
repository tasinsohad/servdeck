import { describe, it, expect, vi, beforeEach } from 'vitest'
import { menu } from './fixtures/menu'

const CODE = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001'
const OTHER_CODE = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbb2002'
const DEVICE = '11111111-1111-4111-8111-111111111111'
const REQUEST = '6f9619ff-8b86-4011-b42d-00c04fc964ff'

const state = vi.hoisted(() => ({
  cookieValue: '' as string | undefined,
  setCookies: [] as { name: string; value: string }[],
  rpcCalls: [] as { fn: string; args: Record<string, unknown> }[],
  adminData: null as unknown,
  tab: null as unknown,
  adminError: null as { code?: string; message: string } | null,
}))

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (name === 'servdeck_guest_device' && state.cookieValue ? { value: state.cookieValue } : undefined),
    set: (name: string, value: string) => {
      state.setCookies.push({ name, value })
      state.cookieValue = value
    },
  }),
}))

vi.mock('next/server', () => ({
  after: () => {},
}))

vi.mock('next/cache', () => ({
  revalidatePath: () => {},
  unstable_cache: (fn: unknown) => fn,
}))

vi.mock('@/lib/push/notify', () => ({
  notifyPendingOrder: async () => {},
  notifyHelpCall: async () => {},
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string) => {
      if (fn === 'get_menu_by_qr') return { data: structuredClone(menu), error: null }
      if (fn === 'get_tab_by_qr') return { data: structuredClone(state.tab), error: null }
      return { data: null, error: null }
    },
  }),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpcCalls.push({ fn, args })
      return { data: state.adminData, error: state.adminError }
    },
  }),
}))

import { joinTable, placeOrder, unlockTableWithQr } from '@/app/t/[qrCode]/order-actions'
import { callHelp } from '@/app/t/[qrCode]/help-actions'

beforeEach(() => {
  state.cookieValue = DEVICE
  state.setCookies = []
  state.rpcCalls = []
  state.adminData = null
  state.tab = null
  state.adminError = null
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('table visit lock and QR unlock actions', () => {
  it('passes the guest browser device UUID to place_order and turns visit_locked into locked', async () => {
    state.adminError = { code: 'P0001', message: 'visit_locked' }
    const res = await placeOrder(CODE, REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])
    expect(res).toEqual({ ok: false, error: 'locked' })
    expect(state.rpcCalls[0]).toMatchObject({
      fn: 'place_order',
      args: { p_code: CODE, p_request_id: REQUEST, p_device_id: DEVICE },
    })
  })

  it('passes the guest browser device UUID to call_help and turns visit_locked into locked', async () => {
    state.adminError = { code: 'P0001', message: 'visit_locked' }
    const res = await callHelp(CODE, 'waiter')
    expect(res).toEqual({ ok: false, error: 'locked' })
    expect(state.rpcCalls).toEqual([
      { fn: 'call_help', args: { p_code: CODE, p_type: 'waiter', p_device_id: DEVICE } },
    ])
  })

  it('rejects non-table QR codes in unlockTableWithQr without touching the database', async () => {
    expect(await unlockTableWithQr('https://example.com/not-servdeck', CODE)).toEqual({
      ok: false,
      error: 'invalid_qr',
    })
    expect(state.rpcCalls).toEqual([])
  })

  it('unlocks the same table or switches tables when scanning a valid Servdeck QR URL', async () => {
    state.adminData = { code: OTHER_CODE, tableLabel: 'T2', restaurantId: 'r1' }
    const res = await unlockTableWithQr(`https://servdeck.com/t/${OTHER_CODE}`, CODE)
    expect(res).toEqual({ ok: true, code: OTHER_CODE, switched: true })
    expect(state.rpcCalls).toEqual([
      { fn: 'unlock_table_with_qr', args: { p_code: OTHER_CODE, p_device_id: DEVICE } },
    ])
  })

  it('turns table_inactive into inactive on QR unlock', async () => {
    state.adminError = { code: 'P0001', message: 'table_inactive' }
    expect(await unlockTableWithQr(`https://servdeck.com/t/${CODE}`, CODE)).toEqual({
      ok: false,
      error: 'inactive',
    })
  })
})

describe('joinTable, a guest’s first visit', () => {
  const now = '2026-12-10T12:00:00.000Z'
  const openTab = { now, lock: null, tab: { id: DEVICE, openedAt: now, orders: [], calls: [] } }

  it('gives the browser an id and joins it to the open tab', async () => {
    state.cookieValue = undefined
    state.tab = openTab
    await joinTable(CODE)
    expect(state.setCookies).toHaveLength(1)
    expect(state.rpcCalls).toEqual([
      { fn: 'attach_device_to_tab', args: { p_code: CODE, p_device_id: state.setCookies[0].value } },
    ])
  })

  it('only gives an id when no tab is open, and keeps an id the browser already has', async () => {
    state.cookieValue = undefined
    state.tab = { now, lock: null, tab: null }
    await joinTable(CODE)
    await joinTable(CODE)
    expect(state.setCookies).toHaveLength(1)
    expect(state.rpcCalls).toEqual([])
  })

  it('does nothing for something that cannot be a table code', async () => {
    state.cookieValue = undefined
    await joinTable('x'.repeat(65))
    expect(state.setCookies).toEqual([])
  })
})
