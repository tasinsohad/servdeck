import { describe, it, expect } from 'vitest'
import { nextTableLabels, sortByLabel } from '@/lib/tables'

describe('nextTableLabels', () => {
  it('starts at T1 when there are no tables', () => {
    expect(nextTableLabels([], 3)).toEqual(['T1', 'T2', 'T3'])
  })
  it('continues after the highest T-number and ignores custom labels', () => {
    expect(nextTableLabels(['T1', 'T2', 'Patio'], 2)).toEqual(['T3', 'T4'])
  })
  it('is case-insensitive about existing labels', () => {
    expect(nextTableLabels(['t7'], 1)).toEqual(['T8'])
  })
  it.each([0, 101, 1.5, Number.NaN])('rejects count %s', (count) => {
    expect(() => nextTableLabels([], count)).toThrow(RangeError)
  })
})

describe('sortByLabel', () => {
  it('sorts numerically within labels', () => {
    const rows = [{ label: 'T10' }, { label: 'T2' }, { label: 'Patio' }, { label: 'T1' }]
    expect(sortByLabel(rows).map((r) => r.label)).toEqual(['Patio', 'T1', 'T2', 'T10'])
  })
  it('does not mutate the input', () => {
    const rows = [{ label: 'T2' }, { label: 'T1' }]
    sortByLabel(rows)
    expect(rows[0].label).toBe('T2')
  })
})
