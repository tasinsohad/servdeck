'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { dictionaries, localized, type Lang } from '@/lib/i18n'
import { formatTaka } from '@/lib/money'
import type { TabOrder, TabSnapshot } from '@/lib/orders/schemas'
import {
  PROGRESS_STEPS,
  applySnapshot,
  formatCountdown,
  progressIndex,
  remainingMs,
  tabTotal,
  type TabViewState,
} from '@/lib/orders/status'
import { useNow } from '@/lib/use-now'
import { fetchTab } from '../order-actions'

const POLL_MS = 5000

type Props = { qrCode: string; lang: Lang; initial: TabSnapshot }

/** Every round of this table's tab, refreshed every 5 s while the page is visible. */
export function TabView({ qrCode, lang, initial }: Props) {
  const t = dictionaries[lang]
  const [view, setView] = useState<TabViewState>({ snapshot: initial, offsetMs: 0, settled: false })
  const [failed, setFailed] = useState(false)
  const now = useNow(1000)

  const initialRef = useRef(initial)
  const inFlight = useRef(false)
  const latestSeq = useRef(0)

  useEffect(() => {
    let cancelled = false
    // Seed the server-clock offset from the page's own snapshot (after render, from a timer).
    const seed = setTimeout(() => {
      if (!cancelled) setView((prev) => ({ ...prev, offsetMs: applySnapshot(prev, initialRef.current, Date.now()).offsetMs }))
    }, 0)
    async function poll() {
      if (document.visibilityState === 'hidden' || inFlight.current) return
      inFlight.current = true
      const seq = ++latestSeq.current
      try {
        const result = await fetchTab(qrCode)
        if (cancelled || seq !== latestSeq.current) return
        if (result.ok) {
          const receivedAt = Date.now()
          setView((prev) => applySnapshot(prev, result.snapshot, receivedAt))
        }
        setFailed(!result.ok)
      } catch {
        if (!cancelled && seq === latestSeq.current) setFailed(true)
      } finally {
        inFlight.current = false
      }
    }
    void poll() // right away: also measures the server clock for the countdown
    const timer = setInterval(poll, POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void poll()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      clearTimeout(seed)
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [qrCode])

  const tab = view.snapshot.tab
  const serverNow = now === null ? null : now + view.offsetMs

  return (
    <section aria-labelledby="my-table-heading" className="space-y-4 px-4">
      <h2 id="my-table-heading" className="text-xl font-semibold">{t.myTable}</h2>
      {failed && <p className="text-sm text-amber-800">{t.refreshFailed}</p>}
      {!tab || tab.orders.length === 0 ? (
        <p className="text-neutral-600">{view.settled ? t.billSettled : t.noOrdersYet}</p>
      ) : (
        <>
          {tab.orders.map((order) => (
            <Round key={order.id} order={order} lang={lang} serverNow={serverNow} />
          ))}
          <p className="border-t pt-3 text-lg font-semibold">
            {t.totalSoFar}: {formatTaka(tabTotal(tab.orders))}
          </p>
        </>
      )}
      <Link href={`/t/${qrCode}`} className="btn">
        {t.orderMore}
      </Link>
    </section>
  )
}

function Round({ order, lang, serverNow }: { order: TabOrder; lang: Lang; serverNow: number | null }) {
  const t = dictionaries[lang]
  const headingId = `round-${order.id}`
  const step = progressIndex(order.status)
  const stepLabels = [t.stepPlaced, t.stepPreparing, t.stepReady, t.stepServed]
  const left =
    order.status === 'accepted' && order.acceptedAt && order.etaMinutes !== null && serverNow !== null
      ? remainingMs(order.acceptedAt, order.etaMinutes, serverNow)
      : null

  return (
    <section aria-labelledby={headingId} className="space-y-2 rounded-lg border p-3">
      <div className="flex items-baseline gap-2">
        <h3 id={headingId} className="font-semibold">{t.round(order.roundNo)}</h3>
        <span className={`ml-auto ${order.status === 'rejected' ? 'text-neutral-500 line-through' : ''}`}>
          {formatTaka(order.total)}
        </span>
      </div>
      {order.status === 'pending_confirm' && <p className="text-amber-800">{t.waitingForConfirm}</p>}
      {order.status === 'rejected' && <p className="text-red-700">{t.rejected(order.rejectReason ?? '')}</p>}
      {step >= 0 && (
        <ol aria-label={t.progress} className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
          {PROGRESS_STEPS.map((name, index) => (
            <li
              key={name}
              aria-current={index === step ? 'step' : undefined}
              className={index <= step ? 'font-semibold text-green-700' : 'text-neutral-500'}
            >
              {stepLabels[index]}
            </li>
          ))}
        </ol>
      )}
      {left !== null && <p className="font-medium">{left > 0 ? t.readyIn(formatCountdown(left)) : t.takingLonger}</p>}
      <ul className="space-y-1 text-sm">
        {order.items.map((item, index) => (
          <li key={index}>
            {item.qty} × {localized(lang, item.nameEn, item.nameBn)}
            {item.options.length > 0 && (
              <span className="text-neutral-600">
                {' '}
                ({item.options.map((option) => localized(lang, option.nameEn, option.nameBn)).join(', ')})
              </span>
            )}
            {item.note && <span className="block text-neutral-600">{t.note(item.note)}</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}
