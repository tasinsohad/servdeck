'use client'

import { STAFF_HELP_LABEL, type StaffCall } from '@/lib/help/schemas'
import { callChimeKeys, sortStaffCalls } from '@/lib/help/status'
import { elapsedMinutes } from '@/lib/orders/status'
import { useNow } from '@/lib/use-now'
import { ChimeButton } from '../chime-button'
import { claimHelpCall, completeHelpCall } from '../help/actions'
import { OrderActionButton } from '../orders/order-action-button'
import { useArrivalChime } from '../use-chime'

type Props = { calls: StaffCall[]; staffId: string; isManager: boolean; onShift: boolean }

/** Customers' help calls, live: "I'm on it" takes one (the first tap wins), "Done" finishes it. */
export function HelpCallsPanel({ calls, staffId, isManager, onShift }: Props) {
  const now = useNow(15_000)
  const chime = useArrivalChime(callChimeKeys(calls))
  const sorted = sortStaffCalls(calls)

  return (
    <section aria-label="Help calls" className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold">Calls ({calls.length})</h2>
        <ChimeButton chime={chime} />
      </div>
      {!isManager && !onShift && (
        <p className="text-sm text-amber-900">
          You are off shift: calls still show here, but your phone won&apos;t get notifications.
        </p>
      )}
      {sorted.length === 0 ? (
        <p className="text-sm text-neutral-600">No one is calling right now.</p>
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

type CallCardProps = { call: StaffCall; now: number | null; mine: boolean; isManager: boolean }

function CallCard({ call, now, mine, isManager }: CallCardProps) {
  const label = `Table ${call.tableLabel}: ${STAFF_HELP_LABEL[call.type]}`
  const escalated = call.status === 'open' && call.escalationCount > 0
  // complete_help_call(): the waiter on the call or a manager; an untaken call only by a manager.
  const canFinish = call.status === 'claimed' ? mine || isManager : isManager
  const ring = escalated
    ? 'border-red-500 ring-2 ring-red-300'
    : call.status === 'open'
      ? 'border-amber-500 ring-2 ring-amber-300'
      : ''

  return (
    <article aria-label={label} className={`space-y-2 rounded-lg border p-3 ${ring}`}>
      <header className="flex flex-wrap items-baseline gap-2">
        <h3 className="font-semibold">{label}</h3>
        {escalated && (
          <span className="rounded-full bg-red-100 px-2 py-0.5 text-sm font-medium text-red-800">Escalated</span>
        )}
        {now !== null && <p className="ml-auto text-sm text-neutral-600">{elapsedMinutes(call.createdAt, now)} min ago</p>}
      </header>
      {call.status === 'claimed' && (
        <p className="text-sm">{mine ? 'You are on it' : `${call.claimedByName ?? 'Someone'} is on it`}</p>
      )}
      <div className="flex flex-wrap items-start gap-2">
        {call.status === 'open' && <OrderActionButton action={claimHelpCall.bind(null, call.id)} label="I'm on it" />}
        {canFinish && (
          <OrderActionButton action={completeHelpCall.bind(null, call.id)} label="Done" className="btn-secondary" />
        )}
      </div>
    </article>
  )
}
