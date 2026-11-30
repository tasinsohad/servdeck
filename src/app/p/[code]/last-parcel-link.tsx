'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { dictionaries, type Lang } from '@/lib/i18n'
import { useCustomerLang } from '@/app/t/[qrCode]/lang-context'

type StoredParcel = { parcelNo: number; token: string }

const keyFor = (code: string) => `servdeck:last-parcel:${code}`

export function saveLastParcel(code: string, parcel: StoredParcel) {
  try {
    window.localStorage.setItem(keyFor(code), JSON.stringify(parcel))
  } catch {
    // storage may be unavailable
  }
}

export function clearLastParcel(code: string) {
  try {
    window.localStorage.removeItem(keyFor(code))
  } catch {
    // ignore
  }
}

/** Shortcut to the most recent parcel ordered from this counter QR on this phone. */
export function LastParcelLink({ code, lang: fallbackLang }: { code: string; lang: Lang }) {
  const lang = useCustomerLang()?.lang ?? fallbackLang
  const t = dictionaries[lang]
  const [stored, setStored] = useState<StoredParcel | null>(null)

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(keyFor(code))
      if (!raw) return
      const parsed: unknown = JSON.parse(raw)
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        typeof (parsed as StoredParcel).parcelNo === 'number' &&
        typeof (parsed as StoredParcel).token === 'string'
      ) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage read after mount
        setStored(parsed as StoredParcel)
      }
    } catch {
      // ignore
    }
  }, [code])

  if (!stored) return null
  return (
    <div className="px-4 pt-3">
      <Link
        href={`/p/${code}/${stored.token}`}
        className="flex min-h-11 items-center justify-between rounded-xl border border-brand/30 bg-brand-tint px-3.5 py-2 text-sm font-semibold text-brand-strong hover:bg-emerald-100"
      >
        <span>{t.lastParcelLink(stored.parcelNo)}</span>
        <span aria-hidden>→</span>
      </Link>
    </div>
  )
}
