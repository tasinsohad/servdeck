import { describe, it, expect } from 'vitest'
import { needsOptions, type ManagerDish } from '@/lib/menu/manager'

function dish(groups: ManagerDish['groups'], available = true): ManagerDish {
  return { id: 'd1', name_en: 'Combo Platter', price: 30000, available, groups }
}

describe('needsOptions', () => {
  it.each<[string, ManagerDish, boolean]>([
    ['a dish without option groups', dish([]), false],
    ['a required group with no options', dish([{ minSelect: 1, maxSelect: 1, optionCount: 0 }]), true],
    ['a required group with enough options', dish([{ minSelect: 1, maxSelect: 1, optionCount: 2 }]), false],
    ['an unavailable dish (it is sold out, not misconfigured)', dish([{ minSelect: 1, maxSelect: 1, optionCount: 0 }], false), false],
  ])('%s → %s', (_label, input, expected) => {
    expect(needsOptions(input)).toBe(expected)
  })
})
