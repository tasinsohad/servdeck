import { describe, it, expect } from 'vitest'
import { slugify, makeRestaurantSlug } from '@/lib/slug'

describe('slugify', () => {
  it('lowercases and hyphenates', () => {
    expect(slugify("Kacchi Bhai's Grill")).toBe('kacchi-bhai-s-grill')
  })
  it('strips accents', () => {
    expect(slugify('Café Rio')).toBe('cafe-rio')
  })
  it('falls back to "restaurant" for non-latin names', () => {
    expect(slugify('স্বাদ')).toBe('restaurant')
  })
  it('caps length at 40 without a trailing hyphen', () => {
    const s = slugify('a'.repeat(39) + ' bbbb')
    expect(s.length).toBeLessThanOrEqual(40)
    expect(s.endsWith('-')).toBe(false)
  })
})

describe('makeRestaurantSlug', () => {
  it('appends the given suffix', () => {
    expect(makeRestaurantSlug('Cafe Rio', 'ab12cd')).toBe('cafe-rio-ab12cd')
  })
  it('appends a random 6-char hex suffix by default', () => {
    expect(makeRestaurantSlug('X')).toMatch(/^x-[0-9a-f]{6}$/)
  })
})
