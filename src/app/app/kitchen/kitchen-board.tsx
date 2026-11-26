'use client'

import { useActionState, useState, type ReactNode } from 'react'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import {
  ETA_STEP,
  MAX_ETA,
  MIN_ETA,
  clampEta,
  elapsedMinutes,
  remainingMs,
  type KitchenColumns,
  type Ticket,
} from '@/lib/orders/status'
import { useNow } from '@/lib/use-now'
import { acceptOrder, markOrderReady, markOrderServed } from '../orders/actions'
import { OrderActionButton } from '../orders/order-action-button'
import { OrderLines } from '../orders/order-lines'
import { RejectOrderForm } from '../orders/reject-order-form'
import { useOrderChime } from './use-order-chime'

type Props = { columns: KitchenColumns; defaultEta: number }

export function KitchenBoard({ columns, defaultEta }: Props) {
  const now = useNow(15_000)
  const chime = useOrderChime(columns.new.map((ticket) => ticket.id))

  return (
    <div className="space-y-4">
      <button type="button" aria-pressed={chime.enabled} onClick={chime.toggle} className="btn-secondary">
        {chime.enabled ? 'Sound on' : 'Enable sound'}
      </button>
      <div className="grid gap-4 lg:grid-cols-3">
        <Column label="New orders" count={columns.new.length} empty="No new orders.">
          {columns.new.map((ticket) => (
            <TicketCard key={ticket.id} ticket={ticket} now={now} fresh>
              <AcceptForm orderId={ticket.id} defaultEta={defaultEta} />
              <RejectOrderForm orderId={ticket.id} />
            </TicketCard>
          ))}
        </Column>
        <Column label="Preparing" count={columns.preparing.length} empty="Nothing cooking.">
          {columns.preparing.map((ticket) => (
            <TicketCard key={ticket.id} ticket={ticket} now={now}>
              <OrderActionButton action={markOrderReady.bind(null, ticket.id)} label="Mark ready" />
            </TicketCard>
          ))}
        </Column>
        <Column label="Ready" count={columns.ready.length} empty="Nothing waiting to be served.">
          {columns.ready.map((ticket) => (
            <TicketCard key={ticket.id} ticket={ticket} now={now}>
              <OrderActionButton action={markOrderServed.bind(null, ticket.id)} label="Mark served" />
            </TicketCard>
          ))}
        </Column>
      </div>
    </div>
  )
}

function Column({ label, count, empty, children }: { label: string; count: number; empty: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="space-y-3 rounded-lg bg-neutral-500/10 p-3">
      <h2 className="font-semibold">
        {label} ({count})
      </h2>
      {count === 0 ? <p className="text-sm text-neutral-600">{empty}</p> : children}
    </section>
  )
}

function dueText(ticket: Ticket, now: number): string | null {
  if (ticket.status !== 'accepted' || !ticket.acceptedAt || ticket.etaMinutes === null) return null
  const left = remainingMs(ticket.acceptedAt, ticket.etaMinutes, now)
  return left > 0 ? `Due in ${Math.max(1, Math.round(left / 60_000))} min` : 'Due now'
}

type TicketCardProps = { ticket: Ticket; now: number | null; fresh?: boolean; children: ReactNode }

function TicketCard({ ticket, now, fresh = false, children }: TicketCardProps) {
  const due = now === null ? null : dueText(ticket, now)
  return (
    <article
      aria-label={`Table ${ticket.tableLabel}, round ${ticket.roundNo}`}
      className={`space-y-3 rounded-lg border bg-background p-3 ${fresh ? 'border-amber-500 ring-2 ring-amber-300' : ''}`}
    >
      <header className="flex items-baseline gap-2">
        <h3 className="text-lg font-semibold">
          Table {ticket.tableLabel} · Round {ticket.roundNo}
        </h3>
        {now !== null && (
          <p className="ml-auto text-sm text-neutral-600">{elapsedMinutes(ticket.placedAt, now)} min ago</p>
        )}
      </header>
      <OrderLines items={ticket.items} />
      {due && <p className="text-sm font-medium">{due}</p>}
      <div className="flex flex-wrap items-start gap-2">{children}</div>
    </article>
  )
}

function AcceptForm({ orderId, defaultEta }: { orderId: string; defaultEta: number }) {
  const [state, action, pending] = useActionState<FormState, FormData>(acceptOrder.bind(null, orderId), {})
  const [eta, setEta] = useState(String(defaultEta))
  const step = (delta: number) => setEta((value) => String(clampEta((Number(value) || defaultEta) + delta)))

  return (
    <form action={action} aria-label="Accept order" className="space-y-2">
      <div className="flex items-end gap-2">
        <button type="button" onClick={() => step(-ETA_STEP)} className="btn-secondary">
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
          className="w-20 rounded-md border border-neutral-300 px-3 py-2"
        />
        <button type="button" onClick={() => step(ETA_STEP)} className="btn-secondary">
          +5 min
        </button>
        <button disabled={pending} className="btn">
          Accept
        </button>
      </div>
      <FormMessage state={state} />
    </form>
  )
}
