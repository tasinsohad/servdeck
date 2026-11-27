'use client'

import { AlertIcon, DropletIcon, HandIcon, ReceiptIcon } from '@/components/icons'
import { STAFF_HELP_LABEL, type StaffCall } from '@/lib/help/schemas'
import { callChimeKeys, sortStaffCalls } from '@/lib/help/status'
import { elapsedMinutes } from '@/lib/orders/status'
import { useNow } from '@/lib/use-now'
import { ChimeButton } from '../chime-button'
import { claimHelpCall, completeHelpCall } from '../help/actions'
import { OrderActionButton } from '../orders/order-action-button'
import { useArrivalChime } from '../use-chime'

type Props = {
  calls: StaffCall[]
  staffId: string
  isManager: boolean
  onShift: boolean
}

/** Customers' help calls, live: "I'm on it" takes one (the first tap wins), "Done" finishes it. */
export function HelpCallsPanel({ calls, staffId, isManager, onShift }: Props) {
  const now = useNow(15_000)
  const chime = useArrivalChime(callChimeKeys(calls))
  const sorted = sortStaffCalls(calls)

  return (
    <section aria-label="Help calls" className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-base font-semibold text-ink">Calls ({calls.length})</h2>
        <ChimeButton chime={chime} />
      </div>
      {!isManager && !onShift && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          You are off shift: calls still show here, but your phone won&apos;t get notifications.
        </p>
      )}
      {sorted.length === 0 ? (
        <p className="card p-4 text-sm text-neutral-500">No one is calling right now.</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {sorted.map((call) => (
            <li key={call.id}>
              <CallCard call={call} now={now} mine={call.claimedBy === staffId} isManager={isManager} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const CALL_ICON = { waiter: HandIcon, bill: ReceiptIcon, water: DropletIcon }

type CallCardProps = {
  call: StaffCall
  now: number | null
  mine: boolean
  isManager: boolean
}

function CallCard({ call, now, mine, isManager }: CallCardProps) {
  const label = `Table ${call.tableLabel}: ${STAFF_HELP_LABEL[call.type]}`
  const escalated = call.status === 'open' && call.escalationCount > 0
  // complete_help_call(): the waiter on the call or a manager; an untaken call only by a manager.
  const canFinish = call.status === 'claimed' ? mine || isManager : isManager
  const Icon = CALL_ICON[call.type]
  const edge = call.status === 'claimed' ? 'border-l-emerald-600' : escalated ? 'border-l-red-600' : 'border-l-red-600'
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
          Escalated
        </div>
      )}
      <div className="space-y-3 p-3">
        <header className="flex items-start gap-3">
          <span
            className={`flex h-12 w-14 shrink-0 flex-col items-center justify-center rounded-lg text-lg font-bold leading-none ${tile}`}
          >
            {call.tableLabel}
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="flex items-center gap-1.5 font-semibold text-ink">
              <Icon className="h-4 w-4 shrink-0" />
              {label}
            </h3>
            {call.status === 'claimed' && (
              <p className="text-sm font-medium text-brand-strong">
                {mine ? 'You are on it' : `${call.claimedByName ?? 'Someone'} is on it`}
              </p>
            )}
          </div>
          {now !== null && (
            <p
              className={`shrink-0 text-sm tabular-nums ${escalated ? 'font-semibold text-red-700' : 'text-neutral-500'}`}
            >
              {elapsedMinutes(call.createdAt, now)} min ago
            </p>
          )}
        </header>
        <div className="flex flex-wrap items-start gap-2">
          {call.status === 'open' && (
            <OrderActionButton
              action={claimHelpCall.bind(null, call.id)}
              label="I'm on it"
              className="btn-action min-h-11 w-full"
              formClassName="w-full"
            />
          )}
          {canFinish && (
            <OrderActionButton
              action={completeHelpCall.bind(null, call.id)}
              label="Done"
              className={`${call.status === 'claimed' ? 'btn-action' : 'btn-secondary'} min-h-11 w-full`}
              formClassName="w-full"
            />
          )}
        </div>
      </div>
    </article>
  )
}
