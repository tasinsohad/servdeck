import { describe, it, expect, vi, beforeEach } from 'vitest'

type SendCall = { subscription: { endpoint: string; keys: unknown }; payload: string; options: unknown }

const state = vi.hoisted(() => ({
  config: null as unknown,
  sendCalls: [] as SendCall[],
  /** endpoint → what sendNotification throws (missing = delivered) */
  failures: new Map<string, unknown>(),
  deleted: [] as string[][],
  updated: [] as { values: Record<string, unknown>; ids: string[] }[],
}))

vi.mock('server-only', () => ({}))
vi.mock('web-push', () => ({
  default: {
    sendNotification: async (subscription: SendCall['subscription'], payload: string, options: unknown) => {
      state.sendCalls.push({ subscription, payload, options })
      const failure = state.failures.get(subscription.endpoint)
      if (failure) throw failure
      return { statusCode: 201, body: '', headers: {} }
    },
  },
}))
vi.mock('@/lib/push/config', () => ({ pushConfig: () => state.config }))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      delete: () => ({
        in: async (_column: string, ids: string[]) => {
          state.deleted.push(ids)
          return { error: null }
        },
      }),
      update: (values: Record<string, unknown>) => ({
        in: async (_column: string, ids: string[]) => {
          state.updated.push({ values, ids })
          return { error: null }
        },
      }),
    }),
  }),
}))

import { sendLocalized, sendPush } from '@/lib/push/send'

const CONFIG = { publicKey: 'public-key', privateKey: 'private-key', subject: 'mailto:push@servdeck.app' }
const message = { title: 'Table T1: Needs a waiter', body: 'Tap to open the calls list.', tag: 'help-c1', url: '/app/live' }
const recipient = (id: string) => ({ id, endpoint: `https://push.example.com/${id}`, p256dh: `p-${id}`, auth: `a-${id}`, lang: 'en' as const })

beforeEach(() => {
  state.config = CONFIG
  state.sendCalls = []
  state.failures = new Map()
  state.deleted = []
  state.updated = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('sendPush', () => {
  it('sends the message to every subscription with the VAPID details', async () => {
    const result = await sendPush([recipient('s1'), recipient('s2')], message)
    expect(result).toEqual({ sent: 2, pruned: 0, failed: 0 })
    expect(state.sendCalls).toHaveLength(2)
    expect(state.sendCalls[0].subscription).toEqual({
      endpoint: 'https://push.example.com/s1',
      keys: { p256dh: 'p-s1', auth: 'a-s1' },
    })
    expect(JSON.parse(state.sendCalls[0].payload)).toEqual(message)
    expect(state.sendCalls[0].options).toMatchObject({
      vapidDetails: { subject: CONFIG.subject, publicKey: CONFIG.publicKey, privateKey: CONFIG.privateKey },
      urgency: 'high',
    })
    expect(state.updated.map((update) => update.ids)).toEqual([['s1', 's2']])
    expect(state.updated[0].values).toHaveProperty('last_success_at')
  })

  it('deletes subscriptions the push service says are gone', async () => {
    state.failures.set('https://push.example.com/s1', { statusCode: 410 })
    state.failures.set('https://push.example.com/s2', { statusCode: 404 })
    const result = await sendPush([recipient('s1'), recipient('s2'), recipient('s3')], message)
    expect(result).toEqual({ sent: 1, pruned: 2, failed: 0 })
    expect(state.deleted).toEqual([['s1', 's2']])
    expect(state.updated.map((update) => update.ids)).toEqual([['s3']])
  })

  it('keeps a subscription after any other failure and logs only the status code', async () => {
    state.failures.set('https://push.example.com/s1', { statusCode: 500 })
    const result = await sendPush([recipient('s1')], message)
    expect(result).toEqual({ sent: 0, pruned: 0, failed: 1 })
    expect(state.deleted).toEqual([])
    expect(console.error).toHaveBeenCalledWith('push send failed', 500)
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('push.example.com')
  })

  it('sends nothing without VAPID settings', async () => {
    state.config = null
    expect(await sendPush([recipient('s1')], message)).toEqual({ sent: 0, pruned: 0, failed: 0 })
    expect(state.sendCalls).toEqual([])
  })

  it('does nothing for an empty audience', async () => {
    expect(await sendPush([], message)).toEqual({ sent: 0, pruned: 0, failed: 0 })
    expect(state.sendCalls).toEqual([])
    expect(state.updated).toEqual([])
  })
})

describe('sendLocalized', () => {
  it('sends everyone the English message when Bangla is not on offer', async () => {
    vi.stubEnv('NEXT_PUBLIC_BANGLA', '')
    try {
      const bn = { ...recipient('s2'), lang: 'bn' as const }
      await sendLocalized([recipient('s1'), bn], (lang) => ({ ...message, title: `${lang} title` }))
      expect(state.sendCalls.map((call) => JSON.parse(call.payload).title)).toEqual(['en title', 'en title'])
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('sends each language group its own message and sums the results', async () => {
    const bn = { ...recipient('s2'), lang: 'bn' as const }
    const result = await sendLocalized([recipient('s1'), bn, recipient('s3')], (lang) => ({
      ...message,
      title: lang === 'bn' ? 'bn title' : 'en title',
    }))
    expect(result).toEqual({ sent: 3, pruned: 0, failed: 0 })
    const titles = Object.fromEntries(
      state.sendCalls.map((call) => [call.subscription.endpoint, JSON.parse(call.payload).title]),
    )
    expect(titles).toEqual({
      'https://push.example.com/s1': 'en title',
      'https://push.example.com/s2': 'bn title',
      'https://push.example.com/s3': 'en title',
    })
  })
})
