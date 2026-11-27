import { describe, it, expect } from 'vitest'
import { dictionaries, localized, pickLang, type Dictionary } from '@/lib/i18n'

describe('pickLang', () => {
  it('uses the lang cookie first', () => {
    expect(pickLang('en', 'bn-BD,bn;q=0.9')).toBe('en')
  })

  it.each([
    ['bn-BD,bn;q=0.9,en;q=0.8', 'bn'],
    ['en-US,en;q=0.9,bn;q=0.8', 'en'],
    ['fr-FR,fr;q=0.9,bn;q=0.5', 'bn'],
    ['fr-FR', 'en'],
    ['bn;q=0,en', 'en'],
    ['en;q=0.5,bn;q=0.8', 'bn'],
  ])('reads Accept-Language %s as %s', (header, lang) => {
    expect(pickLang(undefined, header)).toBe(lang)
  })

  it('defaults to English without a header', () => {
    expect(pickLang(undefined, null)).toBe('en')
  })

  it('ignores an unknown cookie value', () => {
    expect(pickLang('de', 'bn')).toBe('bn')
  })
})

describe('localized', () => {
  it('shows Bangla when there is Bangla text', () => {
    expect(localized('bn', 'Mains', 'প্রধান খাবার')).toBe('প্রধান খাবার')
  })

  it('falls back to English when the Bangla text is empty', () => {
    expect(localized('bn', 'Mango Lassi', ' ')).toBe('Mango Lassi')
    expect(localized('en', 'Mains', 'প্রধান খাবার')).toBe('Mains')
  })
})

describe('dictionaries', () => {
  it('translates every English string into Bangla', () => {
    const sample = (value: unknown) =>
      typeof value === 'function' ? (value as (...args: unknown[]) => string)('X', 2, 3) : value
    for (const key of Object.keys(dictionaries.en) as (keyof Dictionary)[]) {
      expect(sample(dictionaries.bn[key]), key).not.toBe(sample(dictionaries.en[key]))
    }
  })
})

describe('order number text', () => {
  it('names the order and its number in both languages', () => {
    expect(dictionaries.en.orderNumber(42)).toBe('Order #42')
    expect(dictionaries.bn.orderNumber(42)).toBe('অর্ডার #42')
  })
})
