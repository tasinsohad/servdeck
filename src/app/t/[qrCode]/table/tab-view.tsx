'use client'

import Link from 'next/link'
import { dictionaries, localized, type Dictionary, type Lang } from '@/lib/i18n'
import { formatTaka } from '@/lib/money'
import type { OrderStatus, TabOrder, TabSnapshot } from '@/lib/orders/schemas'
import { IDLE_POLL_MS, PROGRESS_STEPS, formatCountdown, progressIndex, remainingMs, tabTotal } from '@/lib/orders/status'
import { useNow } from '@/lib/use-now'
import { HelpButton } from '../help-button'
import { useTabPolling } from '../use-tab-polling'

type Props = { qrCode: string; lang: Lang; initial: TabSnapshot }

/** The customer's words for an order's status, as announced when a round changes. */
function statusText(t: Dictionary, status: OrderStatus): string {
  switch (status) {
    case 'pending_confirm':
      return t.waitingForConfirm
    case 'placed':
      return t.stepPlaced
    case 'accepted':
      return t.stepPreparing
    case 'ready':
      return t.stepReady
    case 'served':
      return t.stepServed
    case 'rejected':
      return t.notAccepted
  }
}

/** Every round of this table's tab, kept current by polling (every 5 s while anything is in progress). */
export function TabView({ qrCode, lang, initial }: Props) {
  const t = dictionaries[lang]
  const { view, calls, failed, inactive, changes, addSentCall } = useTabPolling(qrCode, initial, { idleMs: IDLE_POLL_MS })
  const now = useNow(1000)
  const tab = view.snapshot.tab
  const serverNow = now === null ? null : now + view.offsetMs

  if (inactive) {
    return (
      <section aria-labelledby="my-table-heading" className="space-y-4 px-4">
        <h2 id="my-table-heading" className="text-xl font-semibold">{t.myTable}</h2>
        <div role="alert" className="rounded-md bg-amber-50 p-3 text-amber-900">
          <p className="font-semibold">{t.codeInactive}</p>
          <p>{t.askStaff}</p>
        </div>
      </section>
    )
  }

  return (
    <section aria-labelledby="my-table-heading" className="space-y-4 px-4">
      <h2 id="my-table-heading" className="text-xl font-semibold">{t.myTable}</h2>
      {/* Always rendered so screen readers announce each round's new status. */}
      <p role="status" aria-label={t.orderUpdates} className="sr-only">
        {changes.map((change) => t.roundNowStatus(change.roundNo, statusText(t, change.status))).join('. ')}
      </p>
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
      <HelpButton qrCode={qrCode} lang={lang} calls={calls} onSent={addSentCall} />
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
