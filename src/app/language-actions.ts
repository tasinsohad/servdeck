'use server'

import { cookies } from 'next/headers'
import { isLang } from '@/lib/i18n'
import { STAFF_LANG_COOKIE } from '@/lib/i18n/staff'

/** The language of the pages before login, kept on this phone. */
export async function setAuthLanguage(lang: 'en' | 'bn'): Promise<void> {
  if (!isLang(lang)) return
  ;(await cookies()).set(STAFF_LANG_COOKIE, lang, { maxAge: 60 * 60 * 24 * 365, sameSite: 'lax', path: '/', httpOnly: false })
}
