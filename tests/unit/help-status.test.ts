import { describe, it, expect } from 'vitest'
import type { CustomerCall, StaffCall } from '@/lib/help/schemas'
import { activeCalls, callChimeKeys, mergeCalls, sortStaffCalls } from '@/lib/help/status'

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

  it('replaces an older claimed call of the same type when a fresh call is sent', () => {
    expect(mergeCalls([call('c1', 'claimed')], [call('c2', 'open')])).toEqual([call('c2', 'open')])
  })
})

function staffCall(id: string, status: 'open' | 'claimed', minute: number, escalationCount = 0): StaffCall {
  return {
    id,
    tableLabel: 'T1',
    type: 'waiter',
    status,
    createdAt: `2026-11-29T10:${String(minute).padStart(2, '0')}:00.000Z`,
    claimedAt: status === 'claimed' ? '2026-11-29T10:10:00.000Z' : null,
    claimedBy: status === 'claimed' ? 's1' : null,
    claimedByName: status === 'claimed' ? 'Wasi' : null,
    escalatedAt: escalationCount > 0 ? '2026-11-29T10:12:00.000Z' : null,
    escalationCount,
  }
}

describe('sortStaffCalls', () => {
  it('puts escalated open calls first, then other open calls, then claimed ones, oldest first', () => {
    const calls = [
      staffCall('claimed-old', 'claimed', 0),
      staffCall('open-new', 'open', 5),
      staffCall('open-old', 'open', 1),
      staffCall('escalated', 'open', 3, 1),
    ]
    expect(sortStaffCalls(calls).map((c) => c.id)).toEqual(['escalated', 'open-old', 'open-new', 'claimed-old'])
  })
})

describe('callChimeKeys', () => {
  it('changes for a new open call and for every escalation, not for claimed calls', () => {
    expect(
      callChimeKeys([staffCall('c1', 'open', 0), staffCall('c2', 'open', 1, 2), staffCall('c3', 'claimed', 2)]),
    ).toEqual(['c1:0', 'c2:2'])
  })
})
