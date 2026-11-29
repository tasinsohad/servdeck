import { beforeEach, describe, expect, it, vi } from 'vitest'

const state: { tab: unknown; bill: unknown; billError: { message: string } | null; tabError: { message: string } | null } = {
  tab: null,
  bill: null,
  billError: null,
  tabError: null,
}

vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }))
vi.mock('@/lib/supabase/public', () => ({ createPublicClient: () => ({}) }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string) =>
      fn === 'get_tab_by_qr'
        ? { data: state.tab, error: state.tabError }
        : { data: state.bill, error: state.billError },
  }),
}))

import { loadTab } from '@/app/t/[qrCode]/load'

const TAB = { now: '2026-11-29T10:00:00+00:00', tab: { id: 't1', openedAt: '2026-11-29T10:00:00+00:00', orders: [], calls: [] } }
const BILL = { subtotal: 100, discount: 0, service: 10, vat: 0, total: 110, vatBp: 0, vatInclusive: false, serviceBp: 1000 }

beforeEach(() => {
  state.tab = TAB
  state.bill = BILL
  state.billError = null
  state.tabError = null
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('loadTab', () => {
  it('carries the bill', async () => {
    expect((await loadTab('c'))?.bill).toEqual(BILL)
  })
  it('keeps the tab with bill null when the bill call fails', async () => {
    state.billError = { message: 'boom' }
    const snapshot = await loadTab('c')
    expect(snapshot?.tab?.id).toBe('t1')
    expect(snapshot?.bill).toBeNull()
    expect(console.error).toHaveBeenCalled()
  })
  it('uses bill null when the bill is malformed', async () => {
    state.bill = { ...BILL, total: 1.5 }
    const snapshot = await loadTab('c')
    expect(snapshot?.tab?.id).toBe('t1')
    expect(snapshot?.bill).toBeNull()
  })
  it('still throws when the tab call fails', async () => {
    state.tabError = { message: 'boom' }
    await expect(loadTab('c')).rejects.toBeTruthy()
  })
})
