import { describe, it, expect } from 'vitest'
import { ASSIGNABLE_PLANS, assignDefaults, paymentAmountFor, PRESET_PLANS } from '@/lib/subscription/plans'

const PRESETS = [
  { plan: 'trial' as const, monthlyPrice: null },
  { plan: 'starter' as const, monthlyPrice: 99900 },
  { plan: 'standard' as const, monthlyPrice: 199900 },
  { plan: 'pro' as const, monthlyPrice: 349900 },
  { plan: 'custom' as const, monthlyPrice: null },
]

describe('plans', () => {
  it('lists presets in order and never offers Trial or Free for assignment', () => {
    expect(PRESET_PLANS).toEqual(['trial', 'starter', 'standard', 'pro', 'custom'])
    expect(ASSIGNABLE_PLANS).toEqual(['starter', 'standard', 'pro', 'custom'])
  })

  it('prefills the monthly price from the preset and the payment for the whole length', () => {
    expect(assignDefaults(PRESETS, 'standard', 3)).toEqual({ monthlyPrice: 199900, paymentAmount: 599700 })
    expect(assignDefaults(PRESETS, 'custom', 1)).toEqual({ monthlyPrice: null, paymentAmount: null })
    expect(paymentAmountFor(99900, 12)).toBe(1198800)
  })
})
