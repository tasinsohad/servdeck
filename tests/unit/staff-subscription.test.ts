import { describe, it, expect } from 'vitest'
import { staffEn } from '@/lib/i18n/staff/en'
import { staffBn } from '@/lib/i18n/staff/bn'
import { formatSubscriptionDay, mySubscriptionSchema } from '@/lib/subscription/schemas'

describe('staff subscription dictionary & schema', () => {
  it('translates subscription strings in English and Bangla with Latin digits', () => {
    expect(staffEn.subscription.endingSoonBanner('15 Dec 2026', 3, true)).toContain('trial')
    expect(staffBn.subscription.endingSoonBanner('15 Dec 2026', 3, true)).toContain('ট্রায়াল')
    expect(staffBn.subscription.pausedBanner(false)).toContain('ম্যানেজার')
    expect(formatSubscriptionDay('bn', '2026-12-05')).toMatch(/2026/)
  })

  it('parses get_my_subscription() payload cleanly', () => {
    const parsed = mySubscriptionSchema.parse({
      plan: 'standard',
      kind: 'paid',
      endsOn: '2026-12-31',
      today: '2026-12-01',
      phase: 'active',
      periods: [
        {
          id: '00000000-0000-4000-8000-000000000001',
          kind: 'paid',
          plan: 'standard',
          startsOn: '2026-12-01',
          endsOn: '2026-12-31',
          monthlyPrice: 199900,
        },
      ],
      payments: [
        {
          id: '00000000-0000-4000-8000-000000000002',
          periodId: '00000000-0000-4000-8000-000000000001',
          amount: 199900,
          method: 'bkash',
          reference: 'TRX1',
          paidOn: '2026-12-01',
        },
      ],
      contact: { phone: '+8801711000000', whatsapp: null, bkash: '01711000000' },
    })
    expect(parsed.plan).toBe('standard')
  })
})
