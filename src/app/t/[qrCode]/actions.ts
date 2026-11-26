'use server'

import { cookies } from 'next/headers'
import { LANG_COOKIE, isLang } from '@/lib/i18n'

const ONE_YEAR = 60 * 60 * 24 * 365

/** Remembers the customer's language. Setting a cookie in an action re-renders the current page. */
export async function setLanguage(lang: string): Promise<void> {
  if (!isLang(lang)) return
  const cookieStore = await cookies()
  cookieStore.set(LANG_COOKIE, lang, { path: '/', maxAge: ONE_YEAR, sameSite: 'lax' })
}
