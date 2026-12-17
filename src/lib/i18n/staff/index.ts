import type { Lang } from '@/lib/i18n'
import { staffEn, type StaffText } from './en'
import { staffBn } from './bn'
import { staffEnOnly } from './en-only'
import { banglaEnabled } from '@/lib/languages'

export type { StaffText }

/** The pages before login (login, sign-up, recovery, suspended) remember the choice in this cookie. */
export const STAFF_LANG_COOKIE = 'staff_lang'

/** The texts for a language. Without Bangla on offer (languages.ts), English without any mention of Bangla. */
export function staffText(lang: Lang): StaffText {
  if (!banglaEnabled()) return staffEnOnly
  return lang === 'bn' ? staffBn : staffEn
}

/** The staff member's own choice, else the restaurant's default. */
export function effectiveStaffLang(personal: Lang | null, restaurantDefault: Lang): Lang {
  return personal ?? restaurantDefault
}

// Bangla month and day names with Latin digits (the owner chose English digits); always Dhaka time, 24-hour clock
// by default in both languages (the Bangla locale would otherwise give "02:05 PM"). Callers can override.
const DATE_LOCALE: Record<Lang, string> = { en: 'en-GB', bn: 'bn-BD-u-nu-latn' }

export function staffDateFormat(lang: Lang, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(DATE_LOCALE[lang], { timeZone: 'Asia/Dhaka', hourCycle: 'h23', ...options })
}
