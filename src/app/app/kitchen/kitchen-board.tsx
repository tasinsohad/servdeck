'use client'

import { useActionState, useState, type ReactNode } from 'react'
import { Field } from '@/components/field'
import { AlertIcon, CheckIcon, ClockIcon } from '@/components/icons'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import {
  ETA_STEP,
  MAX_ETA,
  MIN_ETA,
  clampEta,
  elapsedMinutes,
  formatOrderNo,
  remainingMs,
  type KitchenColumns,
  type Ticket,
} from '@/lib/orders/status'
import { useNow } from '@/lib/use-now'
import { ChimeButton } from '../chime-button'
import { useArrivalChime } from '../use-chime'
import { acceptOrder, markOrderReady, markOrderServed } from '../orders/actions'
import { OrderActionButton } from '../orders/order-action-button'
import { OrderLines } from '../orders/order-lines'
import { RejectOrderForm } from '../orders/reject-order-form'

type Props = { columns: KitchenColumns; defaultEta: number }

export function KitchenBoard({ columns, defaultEta }: Props) {
  const now = useNow(15_000)
  const chime = useArrivalChime(columns.new.map((ticket) => ticket.id))

  return (
    <div className="space-y-4">
      <ChimeButton chime={chime} dark />
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Column label="New orders" dot="bg-slate-400" count={columns.new.length} empty="No new orders.">
          {columns.new.map((ticket) => (
            <TicketCard key={ticket.id} ticket={ticket} now={now} fresh>
              <AcceptForm orderId={ticket.id} defaultEta={defaultEta} />
              <RejectOrderForm orderId={ticket.id} dark />
            </TicketCard>
          ))}
        </Column>
        <Column label="Preparing" dot="bg-blue-500" count={columns.preparing.length} empty="Nothing cooking.">
          {columns.preparing.map((ticket) => (
            <TicketCard key={ticket.id} ticket={ticket} now={now}>
              <OrderActionButton
                action={markOrderReady.bind(null, ticket.id)}
                label="Mark ready"
                className="btn-action min-h-12 w-full"
                formClassName="w-full"
              />
            </TicketCard>
          ))}
        </Column>
        <Column label="Ready" dot="bg-emerald-500" count={columns.ready.length} empty="Nothing waiting to be served.">
          {columns.ready.map((ticket) => (
            <TicketCard key={ticket.id} ticket={ticket} now={now} ready>
              <OrderActionButton
                action={markOrderServed.bind(null, ticket.id)}
                label="Mark served"
                className="inline-flex min-h-12 w-full items-center justify-center rounded-lg border border-slate-600 px-4 text-sm font-semibold text-slate-100 transition-colors hover:bg-slate-800 disabled:opacity-50"
                formClassName="w-full"
              />
            </TicketCard>
          ))}
        </Column>
      </div>
    </div>
  )
}

function Column({
  label,
  dot,
  count,
  empty,
  children,
}: {
  label: string
  dot: string
  count: number
  empty: string
  children: ReactNode
}) {
  return (
    <section aria-label={label} className="space-y-3">
      <h2 className="flex items-center gap-2 border-b border-[#1F2937] pb-3 text-lg font-semibold text-slate-50">
        <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${dot}`} />
        {label} ({count})
      </h2>
      {count === 0 ? <p className="text-sm text-slate-400">{empty}</p> : children}
    </section>
  )
}

function dueText(ticket: Ticket, now: number): string | null {
  if (ticket.status !== 'accepted' || !ticket.acceptedAt || ticket.etaMinutes === null) return null
  const left = remainingMs(ticket.acceptedAt, ticket.etaMinutes, now)
  return left > 0 ? `Due in ${Math.max(1, Math.round(left / 60_000))} min` : 'Due now'
}

type TicketCardProps = {
  ticket: Ticket
  now: number | null
  fresh?: boolean
  ready?: boolean
  children: ReactNode
}

function TicketCard({ ticket, now, fresh = false, ready = false, children }: TicketCardProps) {
  const due = now === null ? null : dueText(ticket, now)
  const minutes = now === null ? null : elapsedMinutes(ticket.placedAt, now)
  const level = ready || minutes === null ? 'ok' : minutes >= 20 ? 'red' : minutes >= 10 ? 'amber' : 'ok'
  const chipTone = {
    ok: ready
      ? 'border-emerald-700 bg-emerald-950/50 text-emerald-300'
      : 'border-transparent bg-slate-800 text-slate-300',
    amber: 'border-amber-600 bg-amber-950/40 text-amber-300',
    red: 'border-red-600 bg-red-950/50 text-red-300',
  }[level]
  const border = level === 'red' ? 'border-red-700' : fresh ? 'border-amber-500/70' : 'border-[#1F2937]'
  return (
    <article
      aria-label={`Table ${ticket.tableLabel}, round ${ticket.roundNo}`}
      className={`space-y-3 rounded-lg border bg-[#111827] p-4 ${border}`}
    >
      <header className="flex items-center gap-2 border-b border-[#1F2937] pb-3">
        <h3 className="flex items-center gap-2 text-2xl font-bold text-slate-50">
          <span className="sr-only">Table </span>
          {ticket.tableLabel}
          <span className="sr-only"> · </span>
          <span className="rounded-md bg-slate-800 px-2 py-0.5 text-sm font-medium text-slate-300">
            Round {ticket.roundNo}
          </span>
        </h3>
        <p className="rounded-md bg-slate-800 px-2 py-0.5 text-sm font-semibold tabular-nums text-slate-300">
          {formatOrderNo(ticket.orderNo)}
        </p>
        {minutes !== null && (
          <p
            className={`ml-auto inline-flex items-center gap-1 rounded-md border px-2 py-1 text-sm font-semibold tabular-nums ${chipTone}`}
          >
            {level === 'ok' ? <ClockIcon /> : <AlertIcon />}
            {minutes} min ago
          </p>
        )}
      </header>
      <OrderLines items={ticket.items} dark />
      {due && (
        <p className="rounded-lg border border-blue-900 bg-blue-950/50 px-3 py-2 text-center text-sm font-semibold tabular-nums text-blue-300">
          {due}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </article>
  )
}

function AcceptForm({ orderId, defaultEta }: { orderId: string; defaultEta: number }) {
  const [state, action, pending] = useActionState<FormState, FormData>(acceptOrder.bind(null, orderId), {})
  const [eta, setEta] = useState(String(defaultEta))
  const step = (delta: number) => setEta((value) => String(clampEta((Number(value) || defaultEta) + delta)))
  const stepBtn =
    'inline-flex min-h-12 shrink-0 items-center justify-center whitespace-nowrap rounded-lg border border-slate-600 px-3 text-sm font-semibold text-slate-100 transition-colors hover:bg-slate-800'

  return (
    <form action={action} aria-label="Accept order" className="w-full space-y-3 [&_label>span]:text-slate-400">
      <div className="flex items-end gap-2">
        <button type="button" onClick={() => step(-ETA_STEP)} className={stepBtn}>
          −5 min
        </button>
        <Field
          label="Wait (minutes)"
          name="eta"
          type="number"
          inputMode="numeric"
          min={MIN_ETA}
          max={MAX_ETA}
          value={eta}
          onChange={(event) => setEta(event.currentTarget.value)}
          className="min-h-12 w-20 rounded-lg border border-slate-600 bg-[#0B1220] px-3 py-2 text-center text-lg font-semibold tabular-nums text-slate-50 focus:border-emerald-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
        />
        <button type="button" onClick={() => step(ETA_STEP)} className={stepBtn}>
          +5 min
        </button>
      </div>
      <button disabled={pending} className="btn-action min-h-12 w-full">
        <CheckIcon />
        Accept
      </button>
      <FormMessage state={state} />
    </form>
  )
}
