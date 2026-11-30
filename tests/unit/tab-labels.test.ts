import { describe, it, expect } from 'vitest'
import { staffText } from '@/lib/i18n/staff'
import { parcelOf, tabName } from '@/lib/orders/labels'

const en = staffText('en')
const bn = staffText('bn')

describe('tabName', () => {
  it('names a table tab (no kind: a tab from before part 3 is a table)', () => {
    expect(tabName(en, { tableLabel: 'T4' })).toBe('Table T4')
    expect(tabName(en, { kind: 'table', tableLabel: 'T4', parcel: null })).toBe('Table T4')
    expect(tabName(bn, { tableLabel: 'T4' })).toBe('টেবিল T4')
  })
  it('names a parcel by its number and customer, English digits in Bangla too', () => {
    const tab = { kind: 'takeaway' as const, tableLabel: 'P7', parcel: { no: 7, customerName: 'Rahim' } }
    expect(tabName(en, tab)).toBe('Parcel #7 · Rahim')
    expect(tabName(bn, tab)).toBe('পার্সেল #7 · Rahim')
    expect(parcelOf(tab)).toEqual({ no: 7, customerName: 'Rahim' })
  })
  it('falls back to the short label when a takeaway tab has no parcel details', () => {
    expect(tabName(en, { kind: 'takeaway', tableLabel: 'P7', parcel: null })).toBe('Table P7')
    expect(parcelOf({ kind: 'takeaway', tableLabel: 'P7', parcel: null })).toBeNull()
  })
})
