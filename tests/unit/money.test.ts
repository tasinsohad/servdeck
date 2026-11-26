import { describe, it, expect } from 'vitest'
import { formatTaka, parseTaka, takaAmount } from '@/lib/money'

describe('parseTaka', () => {
  it.each([
    ['250', 25000],
    ['250.5', 25050],
    ['250.50', 25050],
    ['0', 0],
    ['0.05', 5],
    ['৳ 1,250', 125000],
    ['Tk 99', 9900],
    [' 120 ', 12000],
    ['২৫০', 25000],
    ['১২০.৫০', 12050],
    ['100000', 10000000],
  ])('parses %s', (input, poisha) => {
    expect(parseTaka(input)).toBe(poisha)
  })

  it.each(['', 'abc', '-5', '1.234', '12.', '.5', '100000.01', '1e3'])('rejects %s', (input) => {
    expect(parseTaka(input)).toBeNull()
  })
})

describe('formatTaka', () => {
  it.each([
    [25000, '৳ 250'],
    [25050, '৳ 250.50'],
    [5, '৳ 0.05'],
    [0, '৳ 0'],
    [125000, '৳ 1250'],
  ])('formats %i poisha', (poisha, text) => {
    expect(formatTaka(poisha)).toBe(text)
  })
})

describe('takaAmount', () => {
  it('is the editable value for a price field', () => {
    expect(takaAmount(25000)).toBe('250')
    expect(takaAmount(25050)).toBe('250.50')
  })

  it('keeps the sign on negative amounts', () => {
    expect(takaAmount(-50)).toBe('-0.50')
    expect(takaAmount(-25000)).toBe('-250')
    expect(formatTaka(-25000)).toBe('৳ -250')
  })

  it.each([1.5, NaN, Infinity])('rejects non-integer poisha %s', (poisha) => {
    expect(() => takaAmount(poisha)).toThrow(RangeError)
    expect(() => formatTaka(poisha)).toThrow(RangeError)
  })
})
