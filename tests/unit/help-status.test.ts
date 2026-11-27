import { describe, it, expect } from 'vitest'
import type { CustomerCall } from '@/lib/help/schemas'
import { activeCalls, mergeCalls } from '@/lib/help/status'

function call(id: string, status: CustomerCall['status'], createdAt = '2026-11-29T10:00:00.000Z'): CustomerCall {
  return { id, type: 'waiter', status, createdAt, claimedAt: null, doneAt: null }
}

describe('activeCalls', () => {
  it('keeps open and claimed calls, oldest first', () => {
    const calls = [
      call('c3', 'claimed', '2026-11-29T10:02:00.000Z'),
      call('c1', 'done'),
      call('c2', 'open', '2026-11-29T10:01:00.000Z'),
      call('c4', 'cancelled'),
    ]
    expect(activeCalls(calls).map((c) => c.id)).toEqual(['c2', 'c3'])
  })

  it('is empty when nothing is in progress', () => {
    expect(activeCalls([call('c1', 'done')])).toEqual([])
  })
})

describe('mergeCalls', () => {
  it('shows a call this page just sent until a poll returns it', () => {
    expect(mergeCalls([], [call('c1', 'open')])).toEqual([call('c1', 'open')])
  })

  it('prefers the polled copy of a call', () => {
    expect(mergeCalls([call('c1', 'claimed')], [call('c1', 'open')])).toEqual([call('c1', 'claimed')])
  })
})
