import { describe, it, expect, vi, beforeEach } from 'vitest'
import { helpCallMessage } from '@/lib/push/messages'

const state = vi.hoisted(() => ({
  configured: true,
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  recipients: [] as unknown,
  context: null as unknown,
  rpcError: null as { message: string } | null,
  sent: [] as { recipients: unknown; message: { title: string } }[],
}))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/push/config', () => ({
  pushConfig: () => (state.configured ? { publicKey: 'p', privateKey: 'k', subject: 'mailto:push@servdeck.app' } : null),
}))
vi.mock('@/lib/push/send', () => {
  const sendPush = async (recipients: unknown, message: { title: string }) => {
    state.sent.push({ recipients, message })
    return { sent: 1, pruned: 0, failed: 0 }
  }
  // Same grouping as the real sendLocalized, over the mocked sendPush.
  const sendLocalized = async (
    recipients: { lang: 'en' | 'bn' }[],
    build: (lang: 'en' | 'bn') => { title: string },
  ) => {
    for (const lang of ['en', 'bn'] as const) {
      const group = recipients.filter((recipient) => recipient.lang === lang)
      if (group.length > 0) await sendPush(group, build(lang))
    }
    return { sent: recipients.length, pruned: 0, failed: 0 }
  }
  return { sendPush, sendLocalized }
})
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      if (state.rpcError) return { data: null, error: state.rpcError }
      return { data: fn === 'push_recipients' ? state.recipients : state.context, error: null }
    },
  }),
}))

import { notifyHelpCall, notifyOrderReady, notifyPendingOrder } from '@/lib/push/notify'

const WES = { id: 's1', endpoint: 'https://push.example.com/s1', p256dh: 'p', auth: 'a', lang: 'en' as const }
const BANGLA = { id: 's2', endpoint: 'https://push.example.com/s2', p256dh: 'p', auth: 'a', lang: 'bn' as const }
const ORDER = { orderId: 'o1', restaurantId: 'r1', roundNo: 2, orderNo: 9, status: 'ready', tableLabel: 'T3' }

beforeEach(() => {
  state.configured = true
  state.rpc = []
  state.recipients = [WES]
  state.context = ORDER
  state.rpcError = null
  state.sent = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('notify', () => {
  it('sends a new help call to the floor', async () => {
    await notifyHelpCall({ restaurantId: 'r1', callId: 'c1', tableLabel: 'T1', type: 'waiter' })
    expect(state.rpc).toEqual([{ fn: 'push_recipients', args: { p_restaurant_id: 'r1', p_audience: 'floor' } }])
    expect(state.sent).toEqual([
      { recipients: [WES], message: helpCallMessage('en', { callId: 'c1', tableLabel: 'T1', type: 'waiter' }) },
    ])
  })

  it('sends each recipient the push in their own language', async () => {
    state.recipients = [WES, BANGLA]
    await notifyHelpCall({ restaurantId: 'r1', callId: 'c1', tableLabel: 'T1', type: 'bill' })
    expect(state.sent).toEqual([
      { recipients: [WES], message: helpCallMessage('en', { callId: 'c1', tableLabel: 'T1', type: 'bill' }) },
      { recipients: [BANGLA], message: helpCallMessage('bn', { callId: 'c1', tableLabel: 'T1', type: 'bill' }) },
    ])
    expect(state.sent[0].message.title).toBe('Table T1: Wants the bill')
    expect(state.sent[1].message.title).toBe('টেবিল T1: বিল চাইছে')
  })

  it('sends a ready order to the waiters on shift', async () => {
    await notifyOrderReady('o1')
    expect(state.rpc).toEqual([
      { fn: 'order_push_context', args: { p_order_id: 'o1' } },
      { fn: 'push_recipients', args: { p_restaurant_id: 'r1', p_audience: 'waiters' } },
    ])
    expect(state.sent[0].message.title).toBe('Ready: Table T3')
  })

  it('skips an order that is no longer ready', async () => {
    state.context = { ...ORDER, status: 'served' }
    await notifyOrderReady('o1')
    expect(state.sent).toEqual([])
  })

  it('asks the waiters on shift to confirm a new table', async () => {
    state.context = { ...ORDER, status: 'pending_confirm', roundNo: 1 }
    await notifyPendingOrder('o1')
    expect(state.rpc[1]).toEqual({ fn: 'push_recipients', args: { p_restaurant_id: 'r1', p_audience: 'waiters' } })
    expect(state.sent[0].message.title).toBe('New table: T3')
  })

  it('does nothing when push is not configured', async () => {
    state.configured = false
    await notifyHelpCall({ restaurantId: 'r1', callId: 'c1', tableLabel: 'T1', type: 'bill' })
    expect(state.rpc).toEqual([])
    expect(state.sent).toEqual([])
  })

  it('logs and swallows a failed lookup', async () => {
    state.rpcError = { message: 'boom' }
    await expect(notifyHelpCall({ restaurantId: 'r1', callId: 'c1', tableLabel: 'T1', type: 'bill' })).resolves.toBeUndefined()
    expect(state.sent).toEqual([])
    expect(console.error).toHaveBeenCalledWith('read push recipients failed', undefined, 'boom')
  })
})
