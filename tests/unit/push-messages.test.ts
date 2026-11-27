import { describe, it, expect } from 'vitest'
import {
  PUSH_AUDIENCE,
  escalationMessage,
  helpCallMessage,
  orderReadyMessage,
  pendingOrderMessage,
} from '@/lib/push/messages'

describe('push audiences', () => {
  it('sends help calls and escalations to the floor, order news to waiters on shift', () => {
    expect(PUSH_AUDIENCE).toEqual({ helpCall: 'floor', escalation: 'floor', orderReady: 'waiters', pendingOrder: 'waiters' })
  })
})

describe('push messages', () => {
  it('names the table and the request for a help call', () => {
    expect(helpCallMessage({ callId: 'c1', tableLabel: 'T5', type: 'bill' })).toEqual({
      title: 'Table T5: Wants the bill',
      body: 'Tap to open the calls list.',
      tag: 'help-c1',
      url: '/app/live',
    })
  })

  it.each([
    [1, 'nobody has taken it for 2 min'],
    [3, 'nobody has taken it for 6 min'],
  ])('says how long an escalated call has waited (escalation %i)', (count, text) => {
    const message = escalationMessage({ callId: 'c1', tableLabel: 'T5', type: 'waiter', escalationCount: count })
    expect(message.title).toBe('Still waiting: Table T5')
    expect(message.body).toBe(`Needs a waiter · ${text}`)
  })

  it('replaces the help-call notification when it escalates', () => {
    expect(escalationMessage({ callId: 'c1', tableLabel: 'T5', type: 'water', escalationCount: 1 }).tag).toBe(
      helpCallMessage({ callId: 'c1', tableLabel: 'T5', type: 'water' }).tag,
    )
  })

  it('tells waiters a round is ready', () => {
    expect(orderReadyMessage({ orderId: 'o1', tableLabel: 'Patio 2', roundNo: 3, orderNo: 42 })).toEqual({
      title: 'Ready: Table Patio 2',
      body: 'Order #42 · Round 3 is ready to serve.',
      tag: 'order-o1',
      url: '/app/live',
    })
  })

  it('asks waiters to confirm a new table, under the tag the ready push later reuses', () => {
    const pending = pendingOrderMessage({ orderId: 'o1', tableLabel: 'T2', roundNo: 1, orderNo: 7 })
    expect(pending).toEqual({
      title: 'New table: T2',
      body: 'Order #7 · Round 1 is waiting for your confirmation.',
      tag: 'order-o1',
      url: '/app/live',
    })
    expect(pending.tag).toBe(orderReadyMessage({ orderId: 'o1', tableLabel: 'T2', roundNo: 1, orderNo: 7 }).tag)
  })
})
