'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { dictionaries, localized, type Lang } from '@/lib/i18n'
import { formatTaka } from '@/lib/money'
import { parcelStage, type ParcelSnapshot, type ParcelStage } from '@/lib/orders/parcels'
import { IDLE_POLL_MS, formatCountdown, remainingMs, tabTotal } from '@/lib/orders/status'
import { useNow } from '@/lib/use-now'
import { fetchParcel } from '@/app/t/[qrCode]/counter-actions'
import { useCustomerLang } from '@/app/t/[qrCode]/lang-context'
import { clearLastParcel } from '../last-parcel-link'

const POLL_MS = 5000

const STAGE_STYLE: Record<ParcelStage, string> = {
  waiting: 'border-amber-200 bg-amber-50 text-amber-900',
  placed: 'border-line bg-mist text-ink',
  preparing: 'border-brand/30 bg-brand-tint text-brand-strong',
  ready: 'border-emerald-300 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-400',
  collected: 'border-line bg-mist text-neutral-700',
  rejected: 'border-red-200 bg-red-50 text-red-900',
}

export function ParcelStatus({
  code,
  token,
  lang: fallbackLang,
  initial,
}: {
  code: string
  token: string
  lang: Lang
  initial: ParcelSnapshot
}) {
  const lang = useCustomerLang()?.lang ?? fallbackLang
  const t = dictionaries[lang]
  const [snapshot, setSnapshot] = useState(initial)
  const [offsetMs, setOffsetMs] = useState(() => Date.parse(initial.now) - Date.now())
  const [failed, setFailed] = useState(false)
  const [missing, setMissing] = useState(false)
  const now = useNow(1000)

  const parcel = snapshot.parcel
  const stage = parcelStage(parcel)
  const settled = stage === 'collected' || stage === 'rejected'
  const delay = settled ? IDLE_POLL_MS : POLL_MS

  useEffect(() => {
    if (missing) return
    let active = true
    const refresh = async () => {
      const res = await fetchParcel(token)
      if (!active) return
      if (!res.ok) {
        if (res.reason === 'not_found') {
          clearLastParcel(code)
          setMissing(true)
        } else {
          setFailed(true)
        }
        return
      }
      setFailed(false)
      setSnapshot(res.snapshot)
      setOffsetMs(Date.parse(res.snapshot.now) - Date.now())
    }
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, delay)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [code, token, delay, missing])

  useEffect(() => {
    if (settled) clearLastParcel(code)
  }, [settled, code])

  if (missing) {
    return (
      <section className="space-y-4 px-4 pt-6">
        <div role="alert" className="card space-y-2 p-5 text-center">
          <h2 className="text-lg font-bold text-ink">{t.parcelNotFound}</h2>
          <p className="text-sm text-neutral-600">{t.parcelNotFoundHint}</p>
        </div>
        <Link href={`/p/${code}`} className="btn-action min-h-12 w-full justify-center">
          {t.orderAnotherParcel}
        </Link>
      </section>
    )
  }

  const serverNow = now === null ? null : now + offsetMs
  const activeAccepted = parcel.orders.find((order) => order.status === 'accepted' && order.acceptedAt && order.etaMinutes !== null)
  const left =
    activeAccepted && activeAccepted.acceptedAt && activeAccepted.etaMinutes !== null && serverNow !== null
      ? remainingMs(activeAccepted.acceptedAt, activeAccepted.etaMinutes, serverNow)
      : null

  const stageTitle =
    stage === 'waiting'
      ? t.waitingForConfirm
      : stage === 'placed'
        ? t.parcelStagePlaced
        : stage === 'preparing'
          ? t.parcelStagePreparing
          : stage === 'ready'
            ? t.parcelStageReady
            : stage === 'collected'
              ? t.parcelStageCollected
              : t.notAccepted

  return (
    <section aria-labelledby="parcel-heading" className="space-y-4 px-4 pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="parcel-heading" className="text-[19px] font-bold tracking-tight text-ink">
          {t.parcelTitle(parcel.no)} · {parcel.customerName}
        </h2>
        <span className={`chip ml-auto border text-[11px] ${parcel.paid ? 'border-emerald-200 bg-brand-tint text-brand-strong' : 'border-line bg-mist text-neutral-700'}`}>
          {parcel.paid ? t.parcelPaid : t.parcelPayAtCounter}
        </span>
      </div>

      {failed && <p className="text-sm text-amber-800">{t.refreshFailed}</p>}

      <div role="status" className={`card border p-5 text-center shadow-xs ${STAGE_STYLE[stage]}`}>
        <p className="text-lg font-bold">{stageTitle}</p>
        {stage === 'preparing' && left !== null && (
          <p className="mt-2 text-2xl font-bold tabular-nums">
            {left > 0 ? t.readyIn(formatCountdown(left)) : t.takingLonger}
          </p>
        )}
        {stage === 'rejected' && parcel.orders[0]?.rejectReason && (
          <p className="mt-1 text-sm">{t.rejected(parcel.orders[0].rejectReason)}</p>
        )}
        {!settled && <p className="mt-1 text-xs opacity-75">{t.parcelRefreshHint}</p>}
      </div>

      <div className="space-y-3">
        {parcel.orders.map((order) => (
          <article key={order.id} className="card space-y-2 p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-semibold text-neutral-600">
              <span>{t.orderNumber(order.orderNo)}</span>
              {parcel.orders.length > 1 && <span>{t.round(order.roundNo)}</span>}
            </div>
            <ul className="space-y-1 text-[13px]">
              {order.items.map((item, idx) => (
                <li key={idx}>
                  {item.qty} × {localized(lang, item.nameEn, item.nameBn)}
                  {item.options.length > 0 && (
                    <span className="text-neutral-600">
                      {' '}
                      ({item.options.map((o) => localized(lang, o.nameEn, o.nameBn)).join(', ')})
                    </span>
                  )}
                  {item.note && <span className="block text-neutral-600">{t.note(item.note)}</span>}
                </li>
              ))}
            </ul>
            <p className={`border-t border-line pt-2 text-[14px] font-bold tabular-nums ${order.status === 'rejected' ? 'text-neutral-500 line-through' : 'text-ink'}`}>
              {formatTaka(order.total)}
            </p>
          </article>
        ))}
        {parcel.orders.length > 1 && (
          <p className="flex items-center justify-between rounded-lg bg-mist px-4 py-3 text-[15px] font-bold tabular-nums text-ink">
            <span>{t.total}</span>
            <span>{formatTaka(tabTotal(parcel.orders))}</span>
          </p>
        )}
      </div>

      <Link href={`/p/${code}`} className="btn-secondary min-h-12 w-full justify-center">
        {t.orderAnotherParcel}
      </Link>
    </section>
  )
}
