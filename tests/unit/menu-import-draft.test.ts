import { describe, it, expect } from 'vitest'
import { FAKE_MENU } from '@/lib/ai/fake-menu'
import { extractedMenuSchema, type ExtractedDish, type ExtractedMenu, type ExtractedPrice } from '@/lib/ai/menu-schema'
import { countDishes, countFlags, readPrice, reviewDraftSchema, toReviewDraft } from '@/lib/menu-import/draft'

const price = (taka: number | null, confidence: ExtractedPrice['confidence'], text = ''): ExtractedPrice => ({
  text,
  taka,
  confidence,
})

function dish(nameEn: string, nameBn: string): ExtractedDish {
  return {
    name_en: nameEn,
    name_en_source: 'printed',
    name_bn: nameBn,
    name_bn_source: 'printed',
    description_en: '',
    description_en_source: 'printed',
    description_bn: '',
    description_bn_source: 'printed',
    price: price(50, 'clear', '50'),
    option_groups: [],
  }
}

describe('readPrice', () => {
  it.each([
    ['a clear price', price(350, 'clear'), { value: '350', flag: null }],
    ['taka and poisha', price(250.5, 'clear'), { value: '250.50', flag: null }],
    ['an unsure reading, kept but flagged', price(80, 'unsure'), { value: '80', flag: 'unsure' }],
    ['an unreadable price, never guessed', price(null, 'unreadable'), { value: '', flag: 'unreadable' }],
    ['a number the reader could not vouch for', price(120, 'unreadable'), { value: '', flag: 'unreadable' }],
    ['a missing number', price(null, 'clear'), { value: '', flag: 'unreadable' }],
    ['a negative price', price(-5, 'clear'), { value: '', flag: 'unreadable' }],
    ['more than ৳ 100,000', price(150000, 'clear'), { value: '', flag: 'unreadable' }],
    ['three decimals', price(12.345, 'clear'), { value: '', flag: 'unreadable' }],
  ])('%s', (_case, input, expected) => {
    expect(readPrice(input)).toEqual(expected)
  })
})

describe('toReviewDraft', () => {
  const draft = toReviewDraft(FAKE_MENU)

  it('the canned answer fits the schema the menu reader answers in', () => {
    expect(extractedMenuSchema.parse(FAKE_MENU)).toEqual(FAKE_MENU)
  })

  it('keeps categories, dishes and options in order, with keys for the review screen', () => {
    expect(draft.categories.map((c) => [c.key, c.nameEn, c.dishes.map((d) => d.key)])).toEqual([
      ['c0', 'Biryani', ['c0-d0', 'c0-d1']],
      ['c1', 'Drinks', ['c1-d0', 'c1-d1']],
    ])
    expect(draft.categories[0].dishes[0].groups[0].options.map((o) => o.key)).toEqual(['c0-d0-g0-o0', 'c0-d0-g0-o1'])
    expect(draft.notes).toEqual(['The bottom of the photo is folded: check the Morog Polao price.'])
  })

  it('turns a dish into form text: prices in taka, choice counts as text, translations marked', () => {
    expect(draft.categories[0].dishes[0]).toEqual({
      key: 'c0-d0',
      nameEn: 'Kacchi Biryani',
      nameBn: 'কাচ্চি বিরিয়ানি',
      descriptionEn: 'Mutton and fragrant rice, slow-cooked together',
      descriptionBn: '',
      price: '350',
      printed: 'Half 350 / Full 650',
      flag: null,
      auto: ['nameBn'],
      groups: [
        {
          key: 'c0-d0-g0',
          nameEn: 'Size',
          nameBn: 'সাইজ',
          minSelect: '1',
          maxSelect: '1',
          auto: ['nameEn', 'nameBn'],
          options: [
            { key: 'c0-d0-g0-o0', nameEn: 'Half', nameBn: 'হাফ', priceDelta: '0', printed: '350', flag: null, auto: ['nameBn'] },
            { key: 'c0-d0-g0-o1', nameEn: 'Full', nameBn: 'ফুল', priceDelta: '300', printed: '650', flag: null, auto: ['nameBn'] },
          ],
        },
      ],
    })
  })

  it('flags the prices that need a person and leaves unreadable ones empty', () => {
    const [polao] = draft.categories[0].dishes.slice(1)
    const [borhani, lemon] = draft.categories[1].dishes
    expect([polao.price, polao.flag, polao.printed]).toEqual(['', 'unreadable', '২?০'])
    expect([borhani.price, borhani.flag]).toEqual(['60', null])
    expect([lemon.price, lemon.flag]).toEqual(['80', 'unsure'])
  })

  it('starts every category as a new one and marks a translated category name', () => {
    expect(draft.categories.map((c) => [c.target, c.auto])).toEqual([
      ['new', []],
      ['new', ['nameEn']],
    ])
  })

  it('drops nameless dishes and empty categories, and tidies whitespace from the photo', () => {
    const messy: ExtractedMenu = {
      is_menu: true,
      notes: ['  ', 'Photo 2\nis blurry '],
      categories: [
        {
          name_en: 'Rice  \n Dishes',
          name_en_source: 'printed',
          name_bn: '',
          name_bn_source: 'printed',
          dishes: [dish('', ''), dish('Plain   Rice', 'সাদা ভাত')],
        },
        { name_en: 'Empty', name_en_source: 'printed', name_bn: '', name_bn_source: 'printed', dishes: [dish(' ', '')] },
      ],
    }
    const tidy = toReviewDraft(messy)
    expect(tidy.categories.map((c) => [c.key, c.nameEn, c.dishes.map((d) => [d.key, d.nameEn])])).toEqual([
      ['c0', 'Rice Dishes', [['c0-d1', 'Plain Rice']]],
    ])
    expect(tidy.notes).toEqual(['Photo 2 is blurry'])
  })

  it('fits the review document schema', () => {
    expect(reviewDraftSchema.parse(draft)).toEqual(draft)
  })

  it('counts dishes and flagged prices', () => {
    expect(countDishes(draft)).toBe(4)
    expect(countFlags(draft)).toBe(2)
  })

  it('refuses an oversized document', () => {
    const tooMany = { ...draft, categories: Array.from({ length: 51 }, () => draft.categories[0]) }
    expect(reviewDraftSchema.safeParse(tooMany).success).toBe(false)
  })
})
