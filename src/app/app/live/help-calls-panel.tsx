'use client'

import { useOptimistic } from 'react'
import { AlertIcon, CheckIcon, DropletIcon, HandIcon, ReceiptIcon } from '@/components/icons'
import { useT } from '@/components/staff-text'
import type { StaffCall } from '@/lib/help/schemas'
import { callChimeKeys, sortStaffCalls } from '@/lib/help/status'
import { elapsedMinutes } from '@/lib/orders/status'
import { notifyDesktop } from '@/lib/push/desktop-alerts'
import { useNow } from '@/lib/use-now'
import { ChimeButton } from '../chime-button'
import { claimHelpCall, completeHelpCall } from '../help/actions'
import { OrderActionButton } from '../orders/order-action-button'
import { useArrivalChime } from '../use-chime'

export type WaiterArrivalAlert = {
  key: string
  title: string
  body: string
  tag: string
}

type Props = {
  calls: StaffCall[]
  staffId: string
  isManager: boolean
  onShift: boolean
  orderAlerts?: WaiterArrivalAlert[]
}

type OptimisticCall = StaffCall & { optimistic?: boolean; done?: boolean }
type CallOptimisticAction = { type: 'claim'; id: string; staffId: string; name: string } | { type: 'done'; id: string }

function reduceCalls(state: OptimisticCall[], action: CallOptimisticAction): OptimisticCall[] {
  if (action.type === 'claim') {
    return state.map((call) =>
      call.id === action.id
        ? { ...call, status: 'claimed', claimedBy: action.staffId, claimedByName: action.name, optimistic: true }
        : call,
    )
  }
  return state.map((call) => (call.id === action.id ? { ...call, done: true, optimistic: true } : call))
}

/** Customers' help calls, live: "I'm on it" takes one (the first tap wins), "Done" finishes it. */
export function HelpCallsPanel({ calls, staffId, isManager, onShift, orderAlerts = [] }: Props) {
  const t = useT()
  const now = useNow(15_000)
  const alertKeys = [
    ...(isManager ? callChimeKeys(calls) : []),
    ...orderAlerts.map((alert) => alert.key),
  ]
  const chime = useArrivalChime(alertKeys, (freshKeys) => {
    for (const key of freshKeys) {
      const orderAlert = orderAlerts.find((alert) => alert.key === key)
      if (orderAlert) {
        void notifyDesktop({
          title: orderAlert.title,
          body: orderAlert.body,
          tag: orderAlert.tag,
          url: '/app/live',
        })
        continue
      }
      const [callId] = key.split(':')
      const call = calls.find((item) => item.id === callId)
      if (!call) continue
      const escalated = call.escalationCount > 0
      void notifyDesktop(
        {
          title: escalated
            ? t.live.stillWaitingTitle(call.tableLabel)
            : t.live.callLabel(call.tableLabel, t.common.helpTypes[call.type]),
          body: escalated ? t.live.stillWaitingBody(t.common.helpTypes[call.type]) : t.live.openLiveToRespond,
          tag: `help-${call.id}`,
          url: '/app/live',
        },
        { dedupe: false },
      )
    }
  })
  const [optimisticCalls, applyCallAction] = useOptimistic<OptimisticCall[], CallOptimisticAction>(calls, reduceCalls)
  const sorted = sortStaffCalls(optimisticCalls)
  const visibleCount = sorted.filter((call) => !call.done).length

  return (
    <section aria-label={t.live.helpCalls} className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-ink">
          {t.live.calls}
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded bg-red-700 px-1 text-xs font-bold text-white">
            {visibleCount}
          </span>
        </h2>
        <span className="text-xs font-medium text-neutral-600">{t.live.mostUrgentFirst}</span>
      </div>
      <ChimeButton chime={chime} />
      {!isManager && !onShift && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {t.live.offShift}
        </p>
      )}
      {visibleCount === 0 && <p className="card p-4 text-sm text-neutral-500">{t.live.noCalls}</p>}
      {sorted.length > 0 && (
        <ul className="grid gap-3 md:grid-cols-2">
          {sorted.map((call) => (
            <li key={call.id} className={call.done ? 'hidden' : undefined}>
              <CallCard
                call={call}
                now={now}
                mine={call.claimedBy === staffId}
                isManager={isManager}
                onClaim={() => applyCallAction({ type: 'claim', id: call.id, staffId, name: t.live.you })}
                onDone={() => applyCallAction({ type: 'done', id: call.id })}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const CALL_ICON = { waiter: HandIcon, bill: ReceiptIcon, water: DropletIcon }

type CallCardProps = {
  call: OptimisticCall
  now: number | null
  mine: boolean
  isManager: boolean
  onClaim: () => void
  onDone: () => void
}

function CallCard({ call, now, mine, isManager, onClaim, onDone }: CallCardProps) {
  const t = useT()
  const label = t.live.callLabel(call.tableLabel, t.common.helpTypes[call.type])
  const escalated = call.status === 'open' && call.escalationCount > 0
  // complete_help_call(): the waiter on the call or a manager; an untaken call only by a manager.
  const canFinish = call.status === 'claimed' ? mine || isManager : isManager
  const Icon = CALL_ICON[call.type]
  const edge = call.status === 'claimed' ? 'border-l-emerald-600' : 'border-l-red-600'
  const tile =
    call.status === 'claimed'
      ? 'bg-brand-tint text-brand-strong'
      : escalated
        ? 'bg-red-50 text-red-700'
        : 'bg-mist text-ink'

  return (
    <article aria-label={label} className={`card overflow-hidden border-l-4 ${edge}`}>
      {escalated && (
        <div className="flex items-center gap-2 bg-red-700 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-white">
          <AlertIcon className="h-3.5 w-3.5" />
          {t.live.escalated}
          {now !== null && (
            <span className="font-semibold normal-case tracking-normal">
              {t.live.waitingMinutes(elapsedMinutes(call.createdAt, now))}
            </span>
          )}
        </div>
      )}
      <div className="space-y-3 p-3">
        <header className="flex items-start gap-3">
          <span
            className={`flex h-12 w-14 shrink-0 flex-col items-center justify-center rounded-lg border border-line text-lg font-bold leading-none ${tile}`}
          >
            <span className="mb-0.5 text-[10px] font-bold uppercase tracking-wide opacity-80">{t.kitchen.tableWord}</span>
            {call.tableLabel}
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="flex items-center gap-1.5 font-semibold text-ink">
              <Icon className="h-4 w-4 shrink-0" />
              {label}
            </h3>
            {call.status === 'claimed' && (
              <p className="mt-1 inline-flex items-center gap-1 rounded-md bg-brand-tint px-2 py-0.5 text-xs font-semibold text-brand-strong">
                <CheckIcon className="h-3 w-3" />
                {mine ? t.live.youAreOnIt : t.live.someoneIsOnIt(call.claimedByName ?? t.live.someone)}
              </p>
            )}
          </div>
          {now !== null && (
            <p
              className={`shrink-0 rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums ${escalated ? 'border-red-200 bg-red-50 text-red-700' : 'border-line bg-mist text-neutral-700'}`}
            >
              {t.live.minutesAgo(elapsedMinutes(call.createdAt, now))}
            </p>
          )}
        </header>
        <div className="flex flex-wrap items-start gap-2">
          {call.status === 'open' && (
            <OrderActionButton
              action={claimHelpCall.bind(null, call.id)}
              label={t.live.imOnIt}
              onSubmit={onClaim}
              className="btn-action min-h-11 w-full"
              formClassName="w-full"
              icon={<CheckIcon className="h-4 w-4" />}
            />
          )}
          {canFinish && (
            <OrderActionButton
              action={completeHelpCall.bind(null, call.id)}
              label={t.live.done}
              disabled={call.optimistic}
              onSubmit={onDone}
              className={`${call.status === 'claimed' ? 'btn-action' : 'btn-secondary'} min-h-11 w-full`}
              formClassName="w-full"
            />
          )}
        </div>
      </div>
    </article>
  )
}
