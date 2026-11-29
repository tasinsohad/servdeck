import { describe, expect, it } from 'vitest'
import { choiceRule, describeOptions } from '@/lib/menu/summary'
import { staffText } from '@/lib/i18n/staff'

const t = staffText('en')
const bn = staffText('bn')

describe('choiceRule', () => {
  it('describes required single choices', () => {
    expect(choiceRule(t, 1, 1)).toBe('Required · choose 1')
  })
  it('describes required ranges', () => {
    expect(choiceRule(t, 1, 3)).toBe('Required · choose 1–3')
    expect(choiceRule(t, 2, 2)).toBe('Required · choose 2')
  })
  it('describes optional groups', () => {
    expect(choiceRule(t, 0, 1)).toBe('Optional · up to 1')
    expect(choiceRule(t, 0, 2)).toBe('Optional · up to 2')
  })
})

describe('describeOptions', () => {
  it('lists options with their extra price', () => {
    expect(
      describeOptions(t, [
        { name_en: 'Regular', price_delta: 0 },
        { name_en: 'Large', price_delta: 8000 },
      ]),
    ).toBe('Regular, Large +৳ 80')
  })
  it('says when a group has no options yet', () => {
    expect(describeOptions(t, [])).toBe('No options yet')
  })
  it('speaks Bangla with English digits', () => {
    expect(choiceRule(bn, 1, 3)).toBe('আবশ্যক · 1–3টি বেছে নিন')
    expect(describeOptions(bn, [{ name_en: 'Large', price_delta: 8000 }])).toBe('Large +৳ 80')
  })
})
