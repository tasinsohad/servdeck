import { describe, it, expect } from 'vitest'
import {
  HELP_TYPES,
  STAFF_HELP_LABEL,
  customerCallSchema,
  helpCallResultSchema,
  parseStaffCalls,
} from '@/lib/help/schemas'

const call = {
  id: 'c1',
  type: 'bill',
  status: 'open',
  createdAt: '2026-11-29T10:00:00.123456+00:00',
  claimedAt: null,
  doneAt: null,
}

const staffCall = {
  ...call,
  tableLabel: 'T5',
  claimedBy: null,
  claimedByName: null,
  escalatedAt: '2026-11-29T10:02:00+00:00',
  escalationCount: 1,
}

describe('help call schemas', () => {
  it('reads a customer call', () => {
    expect(customerCallSchema.parse(call)).toEqual(call)
  })

  it('refuses a call type the app does not know', () => {
    expect(customerCallSchema.safeParse({ ...call, type: 'coffee' }).success).toBe(false)
  })

  it('reads what call_help() returns', () => {
    const result = helpCallResultSchema.parse({ call, duplicate: false, restaurantId: 'r1', tableLabel: 'T5' })
    expect(result.call.type).toBe('bill')
    expect(result.duplicate).toBe(false)
  })

  it('reads the staff calls list', () => {
    expect(parseStaffCalls([staffCall])[0]).toMatchObject({ tableLabel: 'T5', escalationCount: 1 })
  })

  it('throws when the staff calls list is malformed', () => {
    expect(() => parseStaffCalls(null)).toThrow()
    expect(() => parseStaffCalls([{ ...staffCall, escalationCount: -1 }])).toThrow()
  })

  it('has staff wording for every type', () => {
    expect(Object.keys(STAFF_HELP_LABEL).sort()).toEqual([...HELP_TYPES].sort())
  })
})
