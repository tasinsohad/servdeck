export type Lang = 'en' | 'bn'

export const LANG_COOKIE = 'lang'

export function isLang(value: unknown): value is Lang {
  return value === 'en' || value === 'bn'
}

/**
 * The customer's language: the `lang` cookie if set, otherwise whichever of Bengali or English the
 * browser ranks higher in Accept-Language, otherwise English.
 */
export function pickLang(cookie: string | undefined, acceptLanguage: string | null | undefined): Lang {
  if (isLang(cookie)) return cookie
  const ranked = (acceptLanguage ?? '')
    .split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';')
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='))
      const quality = q ? Number(q.slice(2)) : 1
      return { primary: tag.trim().toLowerCase().split('-')[0], quality: Number.isFinite(quality) ? quality : 0, index }
    })
    .filter((entry) => entry.quality > 0)
    .sort((a, b) => b.quality - a.quality || a.index - b.index)
  const preferred = ranked.find((entry) => entry.primary === 'bn' || entry.primary === 'en')
  return preferred?.primary === 'bn' ? 'bn' : 'en'
}

/** Bangla text when there is some, otherwise the English text. */
export function localized(lang: Lang, en: string, bn: string): string {
  return lang === 'bn' && bn.trim() !== '' ? bn : en
}

export type Dictionary = {
  languageLabel: string
  sections: string
  table: (label: string) => string
  logoAlt: (name: string) => string
  pausedBanner: string
  emptyMenu: string
  unavailableToday: string
  add: string
  addDish: (name: string) => string
  groupRule: (min: number, max: number) => string
  none: string
  chooseAtLeast: (group: string, min: number) => string
  chooseAtMost: (group: string, max: number) => string
  quantity: string
  decrease: string
  increase: string
  noteLabel: string
  notePlaceholder: string
  addToCart: (price: string) => string
  close: string
  added: string
  viewCart: (count: number, total: string) => string
  yourCart: string
  cartEmpty: string
  note: (text: string) => string
  decreaseItem: (name: string) => string
  increaseItem: (name: string) => string
  removeItem: (name: string) => string
  remove: string
  total: string
  orderingOpensSoon: string
  cartChanged: string
  codeInactive: string
  askStaff: string
  restaurantUnavailable: (name: string) => string
}

const en: Dictionary = {
  languageLabel: 'Language',
  sections: 'Menu sections',
  table: (label) => `Table ${label}`,
  logoAlt: (name) => `${name} logo`,
  pausedBanner: 'Ordering is paused right now. You can still browse the menu.',
  emptyMenu: 'The menu is being prepared. Please check back soon.',
  unavailableToday: 'Unavailable today',
  add: 'Add',
  addDish: (name) => `Add ${name}`,
  groupRule: (min, max) =>
    min === 0 ? `Optional · choose up to ${max}` : min === max ? `Required · choose ${min}` : `Required · choose ${min}–${max}`,
  none: 'None',
  chooseAtLeast: (group, min) => (min === 1 ? `Choose an option for ${group}` : `Choose at least ${min} for ${group}`),
  chooseAtMost: (group, max) => `Choose at most ${max} for ${group}`,
  quantity: 'Quantity',
  decrease: 'Decrease quantity',
  increase: 'Increase quantity',
  noteLabel: 'Note for the kitchen (optional)',
  notePlaceholder: 'e.g. no onions',
  addToCart: (price) => `Add to cart · ${price}`,
  close: 'Close',
  added: 'Added to cart',
  viewCart: (count, total) => `View cart · ${count} ${count === 1 ? 'item' : 'items'} · ${total}`,
  yourCart: 'Your cart',
  cartEmpty: 'Your cart is empty.',
  note: (text) => `Note: ${text}`,
  decreaseItem: (name) => `Decrease ${name}`,
  increaseItem: (name) => `Increase ${name}`,
  removeItem: (name) => `Remove ${name}`,
  remove: 'Remove',
  total: 'Total',
  orderingOpensSoon: 'Ordering opens soon',
  cartChanged: 'Some items were removed from your cart because the menu changed.',
  codeInactive: 'This code is no longer active',
  askStaff: 'Please ask a staff member for help.',
  restaurantUnavailable: (name) => `${name} is temporarily unavailable`,
}

const bn: Dictionary = {
  languageLabel: 'ভাষা',
  sections: 'মেনুর বিভাগ',
  table: (label) => `টেবিল ${label}`,
  logoAlt: (name) => `${name} লোগো`,
  pausedBanner: 'এই মুহূর্তে অর্ডার নেওয়া বন্ধ আছে। আপনি মেনু দেখতে পারেন।',
  emptyMenu: 'মেনু তৈরি হচ্ছে। একটু পরে আবার দেখুন।',
  unavailableToday: 'আজ পাওয়া যাচ্ছে না',
  add: 'যোগ করুন',
  addDish: (name) => `${name} যোগ করুন`,
  groupRule: (min, max) =>
    min === 0 ? `ঐচ্ছিক · সর্বোচ্চ ${max}টি` : min === max ? `আবশ্যক · ${min}টি বেছে নিন` : `আবশ্যক · ${min}–${max}টি বেছে নিন`,
  none: 'লাগবে না',
  chooseAtLeast: (group, min) => (min === 1 ? `${group}: একটি বেছে নিন` : `${group}: অন্তত ${min}টি বেছে নিন`),
  chooseAtMost: (group, max) => `${group}: সর্বোচ্চ ${max}টি বেছে নিন`,
  quantity: 'পরিমাণ',
  decrease: 'পরিমাণ কমান',
  increase: 'পরিমাণ বাড়ান',
  noteLabel: 'রান্নাঘরের জন্য নোট (ঐচ্ছিক)',
  notePlaceholder: 'যেমন: পেঁয়াজ ছাড়া',
  addToCart: (price) => `কার্টে যোগ করুন · ${price}`,
  close: 'বন্ধ করুন',
  added: 'কার্টে যোগ হয়েছে',
  viewCart: (count, total) => `কার্ট দেখুন · ${count}টি আইটেম · ${total}`,
  yourCart: 'আপনার কার্ট',
  cartEmpty: 'আপনার কার্ট খালি।',
  note: (text) => `নোট: ${text}`,
  decreaseItem: (name) => `${name} একটি কমান`,
  increaseItem: (name) => `${name} একটি বাড়ান`,
  removeItem: (name) => `${name} বাদ দিন`,
  remove: 'বাদ দিন',
  total: 'মোট',
  orderingOpensSoon: 'শীঘ্রই অর্ডার করা যাবে',
  cartChanged: 'মেনু বদলে যাওয়ায় কিছু আইটেম আপনার কার্ট থেকে সরিয়ে দেওয়া হয়েছে।',
  codeInactive: 'এই কোডটি আর চালু নেই',
  askStaff: 'সাহায্যের জন্য একজন কর্মীকে বলুন।',
  restaurantUnavailable: (name) => `${name} সাময়িকভাবে বন্ধ আছে`,
}

export const dictionaries: Record<Lang, Dictionary> = { en, bn }
