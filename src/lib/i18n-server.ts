import { cookies, headers } from 'next/headers'
import { LANG_COOKIE, pickLang, type Lang } from './i18n'

/** The customer's language for this request (cookie first, then Accept-Language). */
export async function getLang(): Promise<Lang> {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()])
  return pickLang(cookieStore.get(LANG_COOKIE)?.value, headerList.get('accept-language'))
}
