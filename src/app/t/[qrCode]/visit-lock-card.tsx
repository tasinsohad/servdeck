'use client'

import { useCallback, useEffect, useState } from 'react'
import { CameraIcon, LockIcon } from '@/components/icons'
import { dictionaries, type Lang } from '@/lib/i18n'
import { cartStorageKey, emptyCart, serializeCart } from '@/lib/menu/cart'
import type { VisitLock } from '@/lib/orders/schemas'
import { writeCartRaw } from './cart-store'
import { useCustomerLang } from './lang-context'
import { QrUnlockDialog } from './qr-unlock-dialog'

type Props = {
  qrCode: string
  lang: Lang
  lock: VisitLock
  /** Set on My table so scanning to start a new order navigates directly back to the menu. */
  redirectToMenuOnUnlock?: boolean
}

/** Shown when a settled/closed or idle-locked phone tries to view or order until they scan a table QR again. */
export function VisitLockCard({ qrCode, lang: fallbackLang, lock, redirectToMenuOnUnlock = false }: Props) {
  const lang = useCustomerLang()?.lang ?? fallbackLang
  const t = dictionaries[lang]
  const [scannerOpen, setScannerOpen] = useState(false)
  const [opener, setOpener] = useState<HTMLElement | null>(null)
  const closeScanner = useCallback(() => setScannerOpen(false), [])

  useEffect(() => {
    // Discard lingering cart items once the bill is closed so the next scan starts clean.
    if (lock.reason !== 'idle') {
      writeCartRaw(cartStorageKey(qrCode), serializeCart(emptyCart()))
    }
  }, [qrCode, lock.reason])

  const title =
    lock.reason === 'idle'
      ? t.visitLockedIdleTitle
      : lock.reason === 'settled'
        ? t.visitLockedSettledTitle
        : t.visitLockedClosedTitle
  const body = lock.reason === 'idle' ? t.visitLockedIdleBody : t.visitLockedSettledBody
  const cta = lock.reason === 'idle' ? t.scanQrContinue : t.scanQrToUnlock

  return (
    <section aria-labelledby="visit-lock-heading" className="mx-4 mt-6">
      <div className="card space-y-4 p-6 text-center shadow-xs">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-tint text-brand-strong">
          <LockIcon className="h-6 w-6" />
        </div>
        <div className="space-y-1.5">
          <h2 id="visit-lock-heading" className="text-[18px] font-bold tracking-tight text-ink">
            {title}
          </h2>
          <p className="text-[14px] leading-relaxed text-neutral-600">{body}</p>
        </div>
        <button
          type="button"
          onClick={(event) => {
            setOpener(event.currentTarget)
            setScannerOpen(true)
          }}
          className="btn-action min-h-12 w-full justify-center gap-2"
        >
          <CameraIcon className="h-5 w-5" />
          {cta}
        </button>
      </div>
      {scannerOpen && (
        <QrUnlockDialog
          qrCode={qrCode}
          lang={lang}
          opener={opener}
          redirectOnUnlock={redirectToMenuOnUnlock && lock.reason !== 'idle'}
          onClose={closeScanner}
        />
      )}
    </section>
  )
}
