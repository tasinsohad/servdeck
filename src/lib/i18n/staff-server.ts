import 'server-only'
import { cookies, headers } from 'next/headers'
import { pickLang, type Lang } from '@/lib/i18n'
import { STAFF_LANG_COOKIE } from '@/lib/i18n/staff'

/** Language of the pages before login: the staff_lang cookie, else Accept-Language, else English. */
export async function getAuthPageLang(): Promise<Lang> {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()])
  return pickLang(cookieStore.get(STAFF_LANG_COOKIE)?.value, headerList.get('accept-language'))
}
