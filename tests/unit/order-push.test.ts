import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  error: null as { code?: string; message: string } | null,
  after: [] as (() => unknown)[],
  pushed: [] as string[],
}))

vi.mock('next/server', () => ({
  after: (task: () => unknown) => {
    state.after.push(task)
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/auth/staff', () => ({
  requireStaff: async () => ({ staffId: 's1', restaurantId: 'r1', role: 'kitchen' }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc: async () => ({ data: null, error: state.error }) }),
}))
vi.mock('@/lib/push/notify', () => ({
  notifyOrderReady: async (orderId: string) => {
    state.pushed.push(orderId)
  },
}))

import { markOrderReady } from '@/app/app/orders/actions'

const ORDER = '0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'

beforeEach(() => {
  state.error = null
  state.after = []
  state.pushed = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('markOrderReady', () => {
  it('tells the waiters on shift once the order is ready', async () => {
    expect(await markOrderReady(ORDER, {}, new FormData())).toEqual({})
    expect(state.after).toHaveLength(1)
    await state.after[0]()
    expect(state.pushed).toEqual([ORDER])
  })

  it('sends nothing when the order could not be marked ready', async () => {
    state.error = { code: 'P0001', message: 'wrong_status' }
    expect(await markOrderReady(ORDER, {}, new FormData())).toEqual({
      error: 'Someone already updated this order. The board now shows its latest state.',
    })
    expect(state.after).toEqual([])
  })
})
