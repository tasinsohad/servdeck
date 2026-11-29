import { describe, it, expect } from 'vitest'
import { FAKE_MENU } from '@/lib/ai/fake-menu'
import { MAX_IMPORT_DISHES, NOTHING_TO_ADD, toApplyPayload } from '@/lib/menu-import/apply'
import { toReviewDraft } from '@/lib/menu-import/draft'
import { confirmDishPrice, editCategory, editDish, editGroup, editOption, withDefaultTargets } from '@/lib/menu-import/edit'

const fresh = toReviewDraft(FAKE_MENU)
// What a manager does on the review screen: type the unreadable price, confirm the unsure one.
const fixed = confirmDishPrice(editDish(fresh, 'c0-d1', { price: '220' }), 'c1-d1')
const DRINKS_ID = '11111111-1111-4111-8111-111111111111'

const issuesOf = (result: ReturnType<typeof toApplyPayload>) => (result.ok ? [] : result.issues)

describe('toApplyPayload', () => {
  it('will not apply a fresh import until its flagged prices are fixed', () => {
    expect(toApplyPayload(fresh, [])).toEqual({
      ok: false,
      issues: [
        { key: 'c0-d1', message: 'Enter the price of Morog Polao' },
        { key: 'c1-d1', message: 'Check the price of Lemon Mint' },
      ],
    })
  })

  it('turns a fixed draft into the RPC payload, prices in poisha', () => {
    expect(toApplyPayload(fixed, [])).toEqual({
      ok: true,
      dishes: 4,
      // Each dish's draft key, in the payload's order: apply_menu_import returns the new ids the same way.
      dishKeys: ['c0-d0', 'c0-d1', 'c1-d0', 'c1-d1'],
      payload: {
        categories: [
          {
            existingId: null,
            nameEn: 'Biryani',
            nameBn: 'বিরিয়ানি',
            dishes: [
              {
                nameEn: 'Kacchi Biryani',
                nameBn: 'কাচ্চি বিরিয়ানি',
                descriptionEn: 'Mutton and fragrant rice, slow-cooked together',
                descriptionBn: '',
                price: 35000,
                groups: [
                  {
                    nameEn: 'Size',
                    nameBn: 'সাইজ',
                    minSelect: 1,
                    maxSelect: 1,
                    options: [
                      { nameEn: 'Half', nameBn: 'হাফ', priceDelta: 0 },
                      { nameEn: 'Full', nameBn: 'ফুল', priceDelta: 30000 },
                    ],
                  },
                ],
              },
              { nameEn: 'Morog Polao', nameBn: 'মোরগ পোলাও', descriptionEn: '', descriptionBn: '', price: 22000, groups: [] },
            ],
          },
          {
            existingId: null,
            nameEn: 'Drinks',
            nameBn: 'পানীয়',
            dishes: [
              { nameEn: 'Borhani', nameBn: 'বোরহানি', descriptionEn: '', descriptionBn: '', price: 6000, groups: [] },
              { nameEn: 'Lemon Mint', nameBn: 'লেমন মিন্ট', descriptionEn: '', descriptionBn: '', price: 8000, groups: [] },
            ],
          },
        ],
      },
    })
  })

  it('sends the id of an existing category it merges into', () => {
    const merged = withDefaultTargets(fixed, [{ id: DRINKS_ID, nameEn: 'Drinks' }])
    const result = toApplyPayload(merged, [DRINKS_ID])
    expect(result.ok && result.payload.categories[1]).toMatchObject({ existingId: DRINKS_ID, nameEn: '', nameBn: '' })
  })

  it('asks again where a category goes when that category no longer exists', () => {
    const lost = editCategory(fixed, 'c1', { target: DRINKS_ID })
    expect(issuesOf(toApplyPayload(lost, []))).toEqual([{ key: 'c1', message: 'Pick where to add Drinks' }])
  })

  it("checks names and prices with the dish form's rules", () => {
    const bad = editDish(fixed, 'c1-d0', { nameEn: 'x'.repeat(81), price: 'abc' })
    expect(issuesOf(toApplyPayload(bad, []))).toEqual([
      { key: 'c1-d0', message: 'English name is too long' },
      { key: 'c1-d0', message: 'Enter a price like 250 or 250.50' },
    ])
  })

  it('needs enough options for a required group', () => {
    const bad = editGroup(fixed, 'c0-d0-g0', { minSelect: '3', maxSelect: '3' })
    expect(issuesOf(toApplyPayload(bad, []))).toEqual([
      { key: 'c0-d0-g0', message: 'Size needs at least 3 options, or a lower minimum' },
    ])
  })

  it("checks extra prices with the option form's rules", () => {
    const bad = editOption(fixed, 'c0-d0-g0-o1', { priceDelta: '-5' })
    expect(issuesOf(toApplyPayload(bad, []))).toEqual([
      { key: 'c0-d0-g0-o1', message: 'Enter an extra price like 0, 20 or 20.50' },
    ])
  })

  it('a new category needs an English name', () => {
    const bad = editCategory(fixed, 'c0', { nameEn: '   ' })
    expect(issuesOf(toApplyPayload(bad, []))).toEqual([{ key: 'c0', message: 'English name is required' }])
  })

  it('trims text like the forms do', () => {
    const spaced = editDish(fixed, 'c1-d0', { nameEn: '  Borhani  ' })
    const result = toApplyPayload(spaced, [])
    expect(result.ok && result.payload.categories[1].dishes[0].nameEn).toBe('Borhani')
  })

  it('refuses more than 500 dishes in one import, as apply_menu_import does', () => {
    const dish = fixed.categories[1].dishes[0]
    const category = (index: number, count: number) => ({
      ...fixed.categories[1],
      key: `big${index}`,
      dishes: Array.from({ length: count }, (_, n) => ({ ...dish, key: `big${index}-d${n}`, groups: [] })),
    })
    const atCap = { ...fixed, categories: [category(0, 200), category(1, 200), category(2, 100)] }
    expect(toApplyPayload(atCap, [])).toMatchObject({ ok: true, dishes: MAX_IMPORT_DISHES })
    const over = { ...fixed, categories: [category(0, 200), category(1, 200), category(2, 103)] }
    expect(issuesOf(toApplyPayload(over, []))).toEqual([
      { key: 'draft', message: 'One import can add up to 500 dishes. Remove 3 or import the menu in parts.' },
    ])
  })

  it('has nothing to add when every dish was removed', () => {
    expect(toApplyPayload({ version: 1, categories: [], notes: [] }, [])).toEqual({
      ok: false,
      issues: [{ key: 'draft', message: NOTHING_TO_ADD }],
    })
  })
})
