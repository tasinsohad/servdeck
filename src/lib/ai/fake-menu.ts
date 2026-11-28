import type { ExtractedMenu } from './menu-schema'
import type { MenuExtractor } from './types'

// The canned answer of the fake menu reader (SERVDECK_FAKE_AI=1, never in production) and of the unit tests:
// one clear price with sizes, one unreadable price, one unsure price, printed and generated text in both languages.

export const FAKE_MENU: ExtractedMenu = {
  is_menu: true,
  categories: [
    {
      name_en: 'Biryani',
      name_en_source: 'printed',
      name_bn: 'বিরিয়ানি',
      name_bn_source: 'printed',
      dishes: [
        {
          name_en: 'Kacchi Biryani',
          name_en_source: 'printed',
          name_bn: 'কাচ্চি বিরিয়ানি',
          name_bn_source: 'transliterated',
          description_en: 'Mutton and fragrant rice, slow-cooked together',
          description_en_source: 'printed',
          description_bn: '',
          description_bn_source: 'printed',
          price: { text: 'Half 350 / Full 650', taka: 350, confidence: 'clear' },
          option_groups: [
            {
              name_en: 'Size',
              name_en_source: 'translated',
              name_bn: 'সাইজ',
              name_bn_source: 'transliterated',
              min_choices: 1,
              max_choices: 1,
              options: [
                {
                  name_en: 'Half',
                  name_en_source: 'printed',
                  name_bn: 'হাফ',
                  name_bn_source: 'transliterated',
                  extra_price: { text: '350', taka: 0, confidence: 'clear' },
                },
                {
                  name_en: 'Full',
                  name_en_source: 'printed',
                  name_bn: 'ফুল',
                  name_bn_source: 'transliterated',
                  extra_price: { text: '650', taka: 300, confidence: 'clear' },
                },
              ],
            },
          ],
        },
        {
          name_en: 'Morog Polao',
          name_en_source: 'transliterated',
          name_bn: 'মোরগ পোলাও',
          name_bn_source: 'printed',
          description_en: '',
          description_en_source: 'printed',
          description_bn: '',
          description_bn_source: 'printed',
          price: { text: '২?০', taka: null, confidence: 'unreadable' },
          option_groups: [],
        },
      ],
    },
    {
      name_en: 'Drinks',
      name_en_source: 'translated',
      name_bn: 'পানীয়',
      name_bn_source: 'printed',
      dishes: [
        {
          name_en: 'Borhani',
          name_en_source: 'transliterated',
          name_bn: 'বোরহানি',
          name_bn_source: 'printed',
          description_en: '',
          description_en_source: 'printed',
          description_bn: '',
          description_bn_source: 'printed',
          price: { text: '৬০/-', taka: 60, confidence: 'clear' },
          option_groups: [],
        },
        {
          name_en: 'Lemon Mint',
          name_en_source: 'printed',
          name_bn: 'লেমন মিন্ট',
          name_bn_source: 'transliterated',
          description_en: '',
          description_en_source: 'printed',
          description_bn: '',
          description_bn_source: 'printed',
          price: { text: '8O', taka: 80, confidence: 'unsure' },
          option_groups: [],
        },
      ],
    },
  ],
  notes: ['The bottom of the photo is folded: check the Morog Polao price.'],
}

export const FAKE_DELAY_MS = 1_500

/** The canned reader: FAKE_MENU after a short delay, so the progress page is seen. Never calls any API. */
export function createFakeExtractor(delayMs: number = FAKE_DELAY_MS): MenuExtractor {
  return async () => {
    await new Promise((resolve) => setTimeout(resolve, delayMs))
    return { ok: true, menu: FAKE_MENU, usage: null }
  }
}
