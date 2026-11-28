import { describe, it, expect } from 'vitest'
import { FAKE_MENU } from '@/lib/ai/fake-menu'
import { toReviewDraft, type ReviewDraft } from '@/lib/menu-import/draft'
import {
  confirmDishPrice,
  confirmOptionPrice,
  editCategory,
  editDish,
  editGroup,
  editOption,
  removeCategory,
  removeDish,
  removeGroup,
  removeOption,
  withDefaultTargets,
} from '@/lib/menu-import/edit'

const draft = toReviewDraft(FAKE_MENU)
const dish = (d: ReviewDraft, key: string) => d.categories.flatMap((c) => c.dishes).find((x) => x.key === key)!
const kacchiGroup = (d: ReviewDraft) => dish(d, 'c0-d0').groups[0]

describe('review edits', () => {
  it('editing a text field clears only its auto-translated mark', () => {
    const next = editDish(draft, 'c0-d0', { nameBn: 'কাচ্চি' })
    expect(dish(next, 'c0-d0')).toMatchObject({ nameBn: 'কাচ্চি', auto: [] })
    expect(dish(next, 'c1-d0').auto).toEqual(['nameEn'])
  })

  it('typing a price clears its flag; "Price is right" clears it and keeps the price', () => {
    expect(dish(editDish(draft, 'c0-d1', { price: '220' }), 'c0-d1')).toMatchObject({ price: '220', flag: null })
    expect(dish(confirmDishPrice(draft, 'c1-d1'), 'c1-d1')).toMatchObject({ price: '80', flag: null })
  })

  it('removing the last dish of a category removes the category', () => {
    const next = removeDish(removeDish(draft, 'c1-d0'), 'c1-d1')
    expect(next.categories.map((c) => c.key)).toEqual(['c0'])
  })

  it('removes a whole category', () => {
    expect(removeCategory(draft, 'c0').categories.map((c) => c.key)).toEqual(['c1'])
  })

  it('an extra price edit clears its flag; removing the last option removes the group', () => {
    const next = editOption(draft, 'c0-d0-g0-o1', { priceDelta: '320' })
    expect(kacchiGroup(next).options[1]).toMatchObject({ priceDelta: '320', flag: null, auto: ['nameBn'] })
    const bare = removeOption(removeOption(draft, 'c0-d0-g0-o0'), 'c0-d0-g0-o1')
    expect(dish(bare, 'c0-d0').groups).toEqual([])
  })

  it('"Price is right" works for an extra price too', () => {
    const flagged = structuredClone(draft)
    flagged.categories[0].dishes[0].groups[0].options[1].flag = 'unsure'
    expect(kacchiGroup(confirmOptionPrice(flagged, 'c0-d0-g0-o1')).options[1]).toMatchObject({ priceDelta: '300', flag: null })
  })

  it('edits choice limits and group names, and removes a group', () => {
    const next = editGroup(draft, 'c0-d0-g0', { minSelect: '0', nameBn: 'মাপ' })
    expect(kacchiGroup(next)).toMatchObject({ minSelect: '0', maxSelect: '1', nameBn: 'মাপ', auto: ['nameEn'] })
    expect(dish(removeGroup(draft, 'c0-d0-g0'), 'c0-d0').groups).toEqual([])
  })

  it('sets where a category goes and clears its own mark when renamed', () => {
    expect(editCategory(draft, 'c1', { target: '11111111-1111-4111-8111-111111111111' }).categories[1].target).toBe(
      '11111111-1111-4111-8111-111111111111',
    )
    expect(editCategory(draft, 'c1', { nameEn: 'Cold drinks' }).categories[1]).toMatchObject({ nameEn: 'Cold drinks', auto: [] })
  })

  it('never changes the draft it was given', () => {
    const before = structuredClone(draft)
    editDish(draft, 'c0-d1', { price: '220' })
    removeCategory(draft, 'c0')
    expect(draft).toEqual(before)
  })
})

describe('withDefaultTargets', () => {
  it('merges a category into an existing one with the same English name, ignoring case and spaces', () => {
    const next = withDefaultTargets(draft, [
      { id: '11111111-1111-4111-8111-111111111111', nameEn: '  drinks ' },
      { id: '22222222-2222-4222-8222-222222222222', nameEn: 'Desserts' },
    ])
    expect(next.categories.map((c) => c.target)).toEqual(['new', '11111111-1111-4111-8111-111111111111'])
  })

  it('leaves a category the manager already pointed somewhere', () => {
    const chosen = editCategory(draft, 'c1', { target: '22222222-2222-4222-8222-222222222222' })
    const next = withDefaultTargets(chosen, [{ id: '11111111-1111-4111-8111-111111111111', nameEn: 'Drinks' }])
    expect(next.categories[1].target).toBe('22222222-2222-4222-8222-222222222222')
  })
})
