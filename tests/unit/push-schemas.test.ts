import { describe, it, expect } from 'vitest'
import {
  browserSubscriptionSchema,
  escalationsSchema,
  orderPushContextSchema,
  recipientsSchema,
} from '@/lib/push/schemas'

const recipient = { id: 's1', endpoint: 'https://push.example.com/s1', p256dh: 'p', auth: 'a', lang: 'en' as const }

describe('browserSubscriptionSchema', () => {
  it('keeps the endpoint and keys of PushSubscription.toJSON()', () => {
    expect(
      browserSubscriptionSchema.parse({
        endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
        expirationTime: null,
        keys: { p256dh: 'BPk', auth: 'xyz' },
      }),
    ).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'BPk', auth: 'xyz' } })
  })

  it.each([
    ['a plain-http endpoint', { endpoint: 'http://push.example.com/x', keys: { p256dh: 'p', auth: 'a' } }],
    ['missing keys', { endpoint: 'https://push.example.com/x' }],
    ['an empty key', { endpoint: 'https://push.example.com/x', keys: { p256dh: '', auth: 'a' } }],
    ['an endpoint over 1000 characters', { endpoint: `https://push.example.com/${'x'.repeat(1000)}`, keys: { p256dh: 'p', auth: 'a' } }],
    ['a string', 'https://push.example.com/x'],
  ])('refuses %s', (_label, input) => {
    expect(browserSubscriptionSchema.safeParse(input).success).toBe(false)
  })
})

describe('recipientsSchema', () => {
  it('reads push_recipients()', () => {
    expect(recipientsSchema.parse([recipient])).toEqual([recipient])
  })

  it('reads a Bangla recipient', () => {
    expect(recipientsSchema.parse([{ ...recipient, lang: 'bn' }])[0].lang).toBe('bn')
  })

  it.each([['missing', undefined], ['unknown', 'xx']])('falls back to English when lang is %s', (_label, lang) => {
    const bare: Record<string, unknown> = { ...recipient, lang }
    if (lang === undefined) delete bare.lang
    expect(recipientsSchema.parse([bare])[0].lang).toBe('en')
  })

  it('refuses a recipient without keys', () => {
    expect(recipientsSchema.safeParse([{ id: 's1', endpoint: 'https://push.example.com/s1' }]).success).toBe(false)
  })
})

describe('orderPushContextSchema', () => {
  it('reads order_push_context()', () => {
    const context = { orderId: 'o1', restaurantId: 'r1', roundNo: 2, orderNo: 9, status: 'ready', tableLabel: 'T3' }
    expect(orderPushContextSchema.parse(context)).toEqual(context)
  })

  it('refuses a context without an order number', () => {
    const context = { orderId: 'o1', restaurantId: 'r1', roundNo: 2, status: 'ready', tableLabel: 'T3' }
    expect(orderPushContextSchema.safeParse(context).success).toBe(false)
  })

  it('accepts null for an unknown order', () => {
    expect(orderPushContextSchema.parse(null)).toBeNull()
  })
})

describe('escalationsSchema', () => {
  const escalation = {
    callId: 'c1',
    restaurantId: 'r1',
    tableLabel: 'T1',
    type: 'waiter',
    escalationCount: 2,
    createdAt: '2026-11-29T10:00:00+00:00',
    recipients: [recipient],
  }

  it('reads take_escalations()', () => {
    expect(escalationsSchema.parse([escalation])[0].recipients).toEqual([recipient])
  })

  it('refuses an escalation that never escalated', () => {
    expect(escalationsSchema.safeParse([{ ...escalation, escalationCount: 0 }]).success).toBe(false)
  })
})
