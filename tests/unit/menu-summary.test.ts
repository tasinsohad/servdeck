import { describe, expect, it } from 'vitest'
import { choiceRule, describeOptions } from '@/lib/menu/summary'

describe('choiceRule', () => {
  it('describes required single choices', () => {
    expect(choiceRule(1, 1)).toBe('Required · choose 1')
  })
  it('describes required ranges', () => {
    expect(choiceRule(1, 3)).toBe('Required · choose 1–3')
    expect(choiceRule(2, 2)).toBe('Required · choose 2')
  })
  it('describes optional groups', () => {
    expect(choiceRule(0, 1)).toBe('Optional · up to 1')
    expect(choiceRule(0, 2)).toBe('Optional · up to 2')
  })
})

describe('describeOptions', () => {
  it('lists options with their extra price', () => {
    expect(
      describeOptions([
        { name_en: 'Regular', price_delta: 0 },
        { name_en: 'Large', price_delta: 8000 },
      ]),
    ).toBe('Regular, Large +৳ 80')
  })
  it('says when a group has no options yet', () => {
    expect(describeOptions([])).toBe('No options yet')
  })
})
