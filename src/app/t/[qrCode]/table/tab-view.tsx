'use client'

import Link from 'next/link'
import { dictionaries, localized, type Dictionary, type Lang } from '@/lib/i18n'
import { formatTaka } from '@/lib/money'
import type { OrderStatus, TabOrder, TabSnapshot } from '@/lib/orders/schemas'
import { IDLE_POLL_MS, PROGRESS_STEPS, formatCountdown, progressIndex, remainingMs, tabTotal } from '@/lib/orders/status'
import { useNow } from '@/lib/use-now'
import { HelpButton } from '../help-button'
import { useCustomerLang } from '../lang-context'
import { VisitLockCard } from '../visit-lock-card'
import { BillBreakdown } from './bill-breakdown'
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
export function TabView({ qrCode, lang: fallbackLang, initial }: Props) {
  const lang = useCustomerLang()?.lang ?? fallbackLang
  const t = dictionaries[lang]
  const { view, calls, failed, inactive, changes, addSentCall } = useTabPolling(qrCode, initial, { idleMs: IDLE_POLL_MS })
  const now = useNow(1000)
  const tab = view.snapshot.tab
  const lock = view.snapshot.lock ?? null
  const serverNow = now === null ? null : now + view.offsetMs

  if (inactive) {
    return (
      <section aria-labelledby="my-table-heading" className="space-y-4 px-4 pt-4">
        <h2 id="my-table-heading" className="text-[17px] font-bold tracking-tight text-ink">{t.myTable}</h2>
        <div role="alert" className="card border-amber-200 bg-amber-50 p-3 text-amber-900">
          <p className="font-semibold">{t.codeInactive}</p>
          <p>{t.askStaff}</p>
        </div>
      </section>
    )
  }

  return (
    <section aria-labelledby="my-table-heading" className="space-y-4 px-4 pt-4">
      <h2 id="my-table-heading" className="text-[17px] font-bold tracking-tight text-ink">{t.myTable}</h2>
      {/* Always rendered so screen readers announce each round's new status. */}
      <p role="status" aria-label={t.orderUpdates} className="sr-only">
        {changes.map((change) => t.roundNowStatus(change.roundNo, statusText(t, change.status))).join('. ')}
      </p>
      {failed && <p className="text-sm text-amber-800">{t.refreshFailed}</p>}
      {lock ? (
        <>
          <div className="-mx-4">
            <VisitLockCard qrCode={qrCode} lang={lang} lock={lock} redirectToMenuOnUnlock />
          </div>
          {lock.reason === 'idle' && tab && tab.orders.length > 0 && (
            <>
              {tab.orders.map((order) => (
                <Round key={order.id} order={order} lang={lang} serverNow={serverNow} />
              ))}
              <BillBreakdown bill={view.snapshot.bill ?? null} fallbackTotal={tabTotal(tab.orders)} lang={lang} />
            </>
          )}
        </>
      ) : (
        <>
          {!tab || tab.orders.length === 0 ? (
            <p className="card p-4 text-[14px] text-neutral-600 shadow-xs">{view.settled ? t.billSettled : t.noOrdersYet}</p>
          ) : (
            <>
              {tab.orders.map((order) => (
                <Round key={order.id} order={order} lang={lang} serverNow={serverNow} />
              ))}
              <BillBreakdown bill={view.snapshot.bill ?? null} fallbackTotal={tabTotal(tab.orders)} lang={lang} />
            </>
          )}
          <Link href={`/t/${qrCode}`} className="btn-secondary min-h-12 w-full justify-center">
            {t.orderMore}
          </Link>
          <HelpButton qrCode={qrCode} lang={lang} calls={calls} onSent={addSentCall} />
        </>
      )}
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

  const chip =
    order.status === 'rejected'
      ? 'border-red-200 bg-red-50 text-red-700'
      : order.status === 'pending_confirm'
        ? 'border-amber-200 bg-amber-50 text-amber-800'
        : order.status === 'served'
          ? 'border-line bg-mist text-neutral-600'
          : 'border-emerald-200 bg-brand-tint text-brand-strong'

  return (
    <section aria-labelledby={headingId} className="card space-y-3 p-4 shadow-xs">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 id={headingId} className="text-[15px] font-bold tracking-tight text-ink">{t.round(order.roundNo)}</h3>
        <span aria-hidden="true" className="text-neutral-400">·</span>
        <span className="text-[13px] font-semibold tabular-nums text-neutral-600">{t.orderNumber(order.orderNo)}</span>
        <span className={`chip ml-auto border text-[11px] ${chip}`}>{statusText(t, order.status)}</span>
      </div>
      {order.status === 'rejected' && <p className="text-[13px] text-red-700">{t.rejected(order.rejectReason ?? '')}</p>}
      {step >= 0 && (
        <ol aria-label={t.progress} className="grid grid-cols-4 gap-1 text-[11px]">
          {PROGRESS_STEPS.map((name, index) => (
            <li
              key={name}
              aria-current={index === step ? 'step' : undefined}
              className={`border-t-4 pt-1.5 text-center leading-tight ${
                index < step
                  ? 'border-brand/50 text-neutral-600'
                  : index === step
                    ? 'border-brand font-bold text-brand-strong'
                    : 'border-line text-neutral-500'
              }`}
            >
              {stepLabels[index]}
            </li>
          ))}
        </ol>
      )}
      {left !== null && (
        <p className="rounded-lg bg-brand-tint px-3 py-3 text-center text-2xl font-bold tabular-nums text-brand-strong ring-2 ring-brand/30">
          {left > 0 ? t.readyIn(formatCountdown(left)) : t.takingLonger}
        </p>
      )}
      <ul className="space-y-1 border-t border-line pt-3 text-[13px]">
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
      <p className={`flex items-center justify-between border-t border-line pt-2 text-[14px] font-bold tabular-nums ${order.status === 'rejected' ? 'text-neutral-500 line-through' : 'text-ink'}`}>
        {formatTaka(order.total)}
      </p>
    </section>
  )
}
