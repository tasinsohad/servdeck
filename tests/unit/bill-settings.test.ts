import { describe, it, expect } from 'vitest'
import { parsePercent, parseBillSettingsForm, bpToPercent } from '@/lib/bill/schemas'
import { toLatinDigits } from '@/lib/money'

const RATE_MESSAGE = 'Enter a rate like 5 or 7.5 (up to 30 %)'

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

describe('toLatinDigits', () => {
  it('turns Bangla digits into English digits', () => {
    expect(toLatinDigits('৭.৫০')).toBe('7.50')
    expect(toLatinDigits('abc 12')).toBe('abc 12')
  })
})

describe('parsePercent', () => {
  it.each([
    ['5', 500],
    ['7.5', 750],
    ['7.50', 750],
    ['৭.৫', 750],
    ['15 %', 1500],
    ['0.01', 1],
    ['30', 3000],
  ])('%s -> %s', (input, bp) => {
    expect(parsePercent(input)).toBe(bp)
  })
  it.each(['0', '31', '30.01', 'abc', '7.555', '', '-5', '0.00'])('%s -> null', (input) => {
    expect(parsePercent(input)).toBeNull()
  })
})

describe('bpToPercent', () => {
  it('shows basis points as a percent', () => {
    expect(bpToPercent(500)).toBe('5')
    expect(bpToPercent(750)).toBe('7.5')
    expect(bpToPercent(1)).toBe('0.01')
    expect(bpToPercent(0)).toBe('')
  })
})

describe('parseBillSettingsForm', () => {
  it('asks for a rate when VAT is on without one', () => {
    const result = parseBillSettingsForm(form({ vatEnabled: 'on', vatRate: '' }))
    expect(result.success).toBe(false)
    if (!result.success) expect(result.error.issues[0].message).toBe(RATE_MESSAGE)
  })
  it('asks for a rate when service charge is on without one', () => {
    const result = parseBillSettingsForm(form({ serviceEnabled: 'on', serviceRate: 'abc' }))
    expect(result.success).toBe(false)
    if (!result.success) expect(result.error.issues[0].message).toBe(RATE_MESSAGE)
  })
  it('ignores the rate when switched off', () => {
    const result = parseBillSettingsForm(form({ vatRate: '999', serviceRate: 'zzz' }))
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.vatEnabled).toBe(false)
      expect(result.data.vatRateBp).toBe(0)
      expect(result.data.serviceRateBp).toBe(0)
    }
  })
  it('refuses a long address', () => {
    const result = parseBillSettingsForm(form({ address: 'x'.repeat(161) }))
    expect(result.success).toBe(false)
    if (!result.success) expect(result.error.issues[0].message).toBe('Keep the address under 160 characters')
  })
  it('parses a full valid form', () => {
    const result = parseBillSettingsForm(
      form({
        vatEnabled: 'on',
        vatRate: '15',
        vatMode: 'inclusive',
        serviceEnabled: 'on',
        serviceRate: '৫',
        address: ' House 1, Road 2, Dhaka ',
        phone: '01712-345678',
        bin: '000123456-0101',
        footer: 'Thank you!',
      }),
    )
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data).toEqual({
        vatEnabled: true,
        vatRateBp: 1500,
        vatInclusive: true,
        serviceEnabled: true,
        serviceRateBp: 500,
        address: 'House 1, Road 2, Dhaka',
        phone: '01712-345678',
        bin: '000123456-0101',
        footer: 'Thank you!',
      })
    }
  })
  it('defaults VAT to added on top', () => {
    const result = parseBillSettingsForm(form({}))
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.vatInclusive).toBe(false)
  })
})
