'use client'

import type { Lang } from '@/lib/i18n'
import type { TabSnapshot } from '@/lib/orders/schemas'
import { HelpButton } from './help-button'
import { useCustomerLang } from './lang-context'
import { useTabPolling } from './use-tab-polling'

/** Help on the menu page. Polls the tab only while a call is open or claimed (My table polls on its own). */
export function MenuHelp({ qrCode, lang: fallbackLang, initial }: { qrCode: string; lang: Lang; initial: TabSnapshot }) {
  const lang = useCustomerLang()?.lang ?? fallbackLang
  const polling = useTabPolling(qrCode, initial, { idleMs: null })
  if (polling.inactive) return null
  return <HelpButton qrCode={qrCode} lang={lang} calls={polling.calls} onSent={polling.addSentCall} />
}
