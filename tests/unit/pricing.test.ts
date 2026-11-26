import { describe, it, expect } from 'vitest'
import { isOrderable, lineTotal, optionsOf, selectionFromOptionIds, unitPrice, validateSelection, type Selection } from '@/lib/menu/pricing'
import { biryani, lassi } from './fixtures/menu'

describe('validateSelection', () => {
  it('accepts a valid selection and returns option ids in menu order', () => {
    expect(validateSelection(biryani, { extras: ['egg', 'raita'], size: ['large'] })).toEqual({
      ok: true,
      optionIds: ['large', 'raita', 'egg'],
    })
  })

  it('requires the required groups', () => {
    expect(validateSelection(biryani, {})).toEqual({ ok: false, errors: [{ groupId: 'size', reason: 'too_few' }] })
  })

  it('rejects too many choices', () => {
    const result = validateSelection(biryani, { size: ['regular'], extras: ['raita', 'egg', 'salad'] })
    expect(result).toEqual({ ok: false, errors: [{ groupId: 'extras', reason: 'too_many' }] })
  })

  it('rejects an option that belongs to another group', () => {
    const result = validateSelection(biryani, { size: ['raita'] })
    expect(result).toEqual({ ok: false, errors: [{ groupId: 'size', reason: 'unknown_option' }] })
  })

  it('rejects a group the dish does not have', () => {
    const result = validateSelection(biryani, { size: ['large'], drinks: [] })
    expect(result).toEqual({ ok: false, errors: [{ groupId: 'drinks', reason: 'unknown_group' }] })
  })

  it('rejects the same option twice', () => {
    const result = validateSelection(biryani, { size: ['large'], extras: ['raita', 'raita'] })
    expect(result).toEqual({ ok: false, errors: [{ groupId: 'extras', reason: 'duplicate_option' }] })
  })

  it('accepts an empty selection for a dish without options', () => {
    expect(validateSelection(lassi, {})).toEqual({ ok: true, optionIds: [] })
  })

  it('treats a non-array group value as an invalid selection', () => {
    const selection = { size: 'large' } as unknown as Selection
    expect(validateSelection(biryani, selection)).toEqual({
      ok: false,
      errors: [{ groupId: 'size', reason: 'unknown_option' }],
    })
  })
})

describe('selectionFromOptionIds', () => {
  it('groups option ids by their group', () => {
    expect(selectionFromOptionIds(biryani, ['large', 'egg'])).toEqual({ size: ['large'], extras: ['egg'] })
  })

  it('returns null when an option is not on the dish', () => {
    expect(selectionFromOptionIds(biryani, ['large', 'gone'])).toBeNull()
  })
})

describe('unitPrice and lineTotal', () => {
  it('adds the option deltas to the dish price', () => {
    expect(unitPrice(biryani, ['large', 'raita'])).toBe(32000)
  })

  it('multiplies by quantity', () => {
    expect(lineTotal(biryani, ['large', 'raita'], 2)).toBe(64000)
  })

  it.each([0, 21, 1.5])('rejects quantity %s', (qty) => {
    expect(() => lineTotal(biryani, ['large'], qty)).toThrow(RangeError)
  })

  it('refuses an option that is not on the dish', () => {
    expect(() => unitPrice(biryani, ['nope'])).toThrow('does not belong')
  })
})

describe('optionsOf', () => {
  it('returns the chosen options in menu order', () => {
    expect(optionsOf(biryani, ['egg', 'large']).map((o) => o.nameEn)).toEqual(['Large', 'Boiled egg'])
  })
})

describe('isOrderable', () => {
  const group = biryani.groups[0]
  const withGroup = (patch: Partial<typeof group>) => ({ ...lassi, groups: [{ ...group, ...patch }] })

  it('accepts dishes whose rules can be met', () => {
    expect(isOrderable(biryani)).toBe(true)
    expect(isOrderable(lassi)).toBe(true)
  })

  it('refuses unavailable dishes', () => {
    expect(isOrderable({ ...lassi, available: false })).toBe(false)
  })

  it('refuses a group that requires more options than it has', () => {
    expect(isOrderable(withGroup({ minSelect: 3, maxSelect: 3 }))).toBe(false)
    expect(isOrderable(withGroup({ options: [], minSelect: 1 }))).toBe(false)
  })

  it('refuses a group whose maximum is below its minimum', () => {
    expect(isOrderable(withGroup({ minSelect: 2, maxSelect: 1 }))).toBe(false)
  })

  it('accepts a group that requires exactly all its options', () => {
    expect(isOrderable(withGroup({ minSelect: 2, maxSelect: 2 }))).toBe(true)
  })
})
