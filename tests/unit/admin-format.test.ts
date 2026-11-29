import { describe, it, expect } from 'vitest'
import {
  attentionText,
  auditActionLabel,
  averageOrder,
  auditValueForRole,
  describeChange,
  formatBytes,
  maskPhoneForAudit,
  formatDay,
  formatDhaka,
  maskPhone,
} from '@/lib/admin/format'

describe('admin formatting', () => {
  it('shows times in Dhaka', () => {
    expect(formatDhaka('2026-11-30T08:05:00Z')).toBe('30 Nov 2026, 14:05')
    expect(formatDhaka('2026-11-30T20:00:00Z', false)).toBe('1 Dec 2026')
    expect(formatDhaka(null)).toBe('—')
    expect(formatDay('2026-11-03')).toBe('3 Nov')
  })

  it('masks staff mobile numbers', () => {
    expect(maskPhone('+8801712345678')).toBe('01712-•••678')
    expect(maskPhone(null)).toBe('—')
  })

  it('shows storage in KB or MB', () => {
    expect(formatBytes(0)).toBe('0 KB')
    expect(formatBytes(1536)).toBe('2 KB')
    expect(formatBytes(5 * 1048576 + 104858)).toBe('5.1 MB')
  })

  it('averages paid orders in whole poisha', () => {
    expect(averageOrder(100000, 3)).toBe(33333)
    expect(averageOrder(0, 0)).toBe(0)
  })

  it.each([
    [{ reason: 'unanswered_calls', limit: null, used: 2, max: null }, '2 escalated help calls waiting'],
    [{ reason: 'near_limit', limit: 'tables', used: 27, max: 30 }, 'Tables: 27 of 30'],
    [{ reason: 'near_limit', limit: 'storage', used: 90 * 1048576, max: 100 * 1048576 }, 'Photo storage: 90.0 MB of 100.0 MB'],
    [{ reason: 'no_menu', limit: null, used: null, max: null }, 'No dishes yet, a day after sign-up'],
  ] as const)('explains %j', (item, text) => {
    expect(attentionText({ restaurantId: 'r1', name: 'Cafe', ...item })).toBe(text)
  })

  it('names audit actions, and falls back to the raw action', () => {
    expect(auditActionLabel('restaurant_suspended')).toBe('Suspended restaurant')
    expect(auditActionLabel('something_new')).toBe('something new')
  })

  it('describes what changed', () => {
    expect(describeChange({ status: 'active', plan: 'free' }, { status: 'suspended', plan: 'free' })).toBe(
      'status: active → suspended',
    )
    expect(describeChange(null, { stage: 'password' })).toBe('stage: password')
    expect(describeChange({ maxTables: 30 }, { maxTables: 50 })).toBe('maxTables: 30 → 50')
  })

  it("hides the AI key's last 4 from support admins, keeping that a key was saved", () => {
    const before = { keySet: false, keyLast4: null, provider: 'anthropic' }
    const after = { keySet: true, keyLast4: 'abcd', provider: 'anthropic' }
    expect(describeChange(auditValueForRole(before, 'owner'), auditValueForRole(after, 'owner'))).toBe(
      'keySet: false → true; keyLast4: null → abcd',
    )
    const shown = describeChange(auditValueForRole(before, 'support'), auditValueForRole(after, 'support'))
    expect(shown).toBe('keySet: false → true; keyLast4: null → hidden')
    expect(JSON.stringify(auditValueForRole(after, 'support'))).not.toContain('abcd')
    expect(auditValueForRole(null, 'support')).toBeNull()
    expect(auditValueForRole({ status: 'active' }, 'support')).toEqual({ status: 'active' })
  })
})

describe('maskPhoneForAudit', () => {
  it('keeps the country prefix and the last 3 digits only', () => {
    expect(maskPhoneForAudit('+8801712345678')).toBe('+880*******678')
  })
})
