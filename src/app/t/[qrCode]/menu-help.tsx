'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import type { Lang } from '@/lib/i18n'
import { cartStorageKey, emptyCart, serializeCart } from '@/lib/menu/cart'
import type { TabSnapshot } from '@/lib/orders/schemas'
import { writeCartRaw } from './cart-store'
import { HelpButton } from './help-button'
import { useCustomerLang } from './lang-context'
import { useTabPolling } from './use-tab-polling'

/** Help on the menu page. Polls for call progress and refreshes immediately if the visit locks (settled/idle). */
export function MenuHelp({ qrCode, lang: fallbackLang, initial }: { qrCode: string; lang: Lang; initial: TabSnapshot }) {
  const lang = useCustomerLang()?.lang ?? fallbackLang
  const router = useRouter()
  const polling = useTabPolling(qrCode, initial, { idleMs: null })
  const lock = polling.view.snapshot.lock

  useEffect(() => {
    if (!lock) return
    if (lock.reason !== 'idle') writeCartRaw(cartStorageKey(qrCode), serializeCart(emptyCart()))
    router.refresh()
  }, [lock, qrCode, router])

  if (polling.inactive || lock) return null
  return <HelpButton qrCode={qrCode} lang={lang} calls={polling.calls} onSent={polling.addSentCall} />
}
