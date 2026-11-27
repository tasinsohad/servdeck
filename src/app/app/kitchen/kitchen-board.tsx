'use client'

import { useRouter } from 'next/navigation'
import { useActionState, useOptimistic, useState, type ReactNode } from 'react'
import {
  AlarmIcon,
  AlertIcon,
  BanIcon,
  CheckIcon,
  ClockIcon,
  HourglassIcon,
  MinusIcon,
  PlusIcon,
  RefreshIcon,
  TimerIcon,
  UtensilsIcon,
} from '@/components/icons'
import { LogoMark } from '@/components/logo'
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
import { notifyDesktop } from '@/lib/push/desktop-alerts'
import { ChimeButton } from '../chime-button'
import { DesktopAlertButton } from '../desktop-alert-button'
import { useArrivalChime } from '../use-chime'
import { acceptOrder, markOrderReady, markOrderServed } from '../orders/actions'
import { OrderActionButton } from '../orders/order-action-button'
import { OrderLines } from '../orders/order-lines'
import { RejectOrderForm } from '../orders/reject-order-form'

type Props = {
  columns: KitchenColumns
  defaultEta: number
  restaurantName: string
  soldOutCount: number
  live: ReactNode
  children: ReactNode
}

const DHABA_DATE = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dhaka',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
})
const DHAKA_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dhaka',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

type OptimisticTicket = Ticket & { optimistic?: boolean; hidden?: boolean }
type OptimisticColumns = {
  new: OptimisticTicket[]
  preparing: OptimisticTicket[]
  ready: OptimisticTicket[]
}
type KitchenOptimisticAction =
  | { type: 'accept'; orderId: string; etaMinutes: number; acceptedAt: string }
  | { type: 'ready'; orderId: string }
  | { type: 'remove'; orderId: string }

function reduceKitchenColumns(state: OptimisticColumns, action: KitchenOptimisticAction): OptimisticColumns {
  if (action.type === 'accept') {
    const ticket = state.new.find((item) => item.id === action.orderId)
    if (!ticket) return state
    const moved: OptimisticTicket = {
      ...ticket,
      status: 'accepted',
      etaMinutes: action.etaMinutes,
      acceptedAt: action.acceptedAt,
      optimistic: true,
    }
    return {
      new: state.new.filter((item) => item.id !== action.orderId),
      preparing: [...state.preparing, moved],
      ready: state.ready,
    }
  }
  if (action.type === 'ready') {
    const ticket = state.preparing.find((item) => item.id === action.orderId)
    if (!ticket) return state
    const moved: OptimisticTicket = { ...ticket, status: 'ready', optimistic: true }
    return {
      new: state.new,
      preparing: state.preparing.filter((item) => item.id !== action.orderId),
      ready: [...state.ready, moved],
    }
  }
  return {
    new: state.new.map((item) => (item.id === action.orderId ? { ...item, hidden: true } : item)),
    preparing: state.preparing.map((item) => (item.id === action.orderId ? { ...item, hidden: true } : item)),
    ready: state.ready.map((item) => (item.id === action.orderId ? { ...item, hidden: true } : item)),
  }
}

export function KitchenBoard({ columns, defaultEta, restaurantName, soldOutCount, live, children }: Props) {
  const router = useRouter()
  const now = useNow(15_000)
  const clock = useNow(1_000)
  const [optimistic, moveTicket] = useOptimistic<OptimisticColumns, KitchenOptimisticAction>(
    columns,
    reduceKitchenColumns,
  )
  const chime = useArrivalChime(
    columns.new.map((ticket) => ticket.id),
    (freshIds) => {
      for (const id of freshIds) {
        const ticket = columns.new.find((item) => item.id === id)
        if (!ticket) continue
        const summary = ticket.items.map((line) => `${line.qty}× ${line.nameEn}`).join(', ')
        void notifyDesktop({
          title: `New order: Table ${ticket.tableLabel}`,
          body: `${formatOrderNo(ticket.orderNo)} · ${summary}`,
          tag: `order-${ticket.id}`,
          url: '/app/kitchen',
        })
      }
    },
  )
  const newCount = optimistic.new.filter((ticket) => !ticket.hidden).length
  const preparingCount = optimistic.preparing.filter((ticket) => !ticket.hidden).length
  const readyCount = optimistic.ready.filter((ticket) => !ticket.hidden).length
  const active = newCount + preparingCount + readyCount
  const showSoldOut = () => {
    const list = document.getElementById('sold-out')
    list?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    list?.focus({ preventScroll: true })
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-[#1F2937] px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <LogoMark tone="light" className="h-7 w-8" />
          <h1 className="text-2xl font-bold tracking-tight text-slate-50">Kitchen</h1>
        </div>
        <div className="[&>p]:!bg-emerald-950/60 [&>p]:!text-emerald-300 [&>p]:ring-1 [&>p]:ring-emerald-800">
          {live}
        </div>
        <p className="border-l border-[#1F2937] pl-4 text-sm text-slate-400">
          {restaurantName}
          {clock !== null && ` · ${DHABA_DATE.format(clock)}`}
        </p>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#1F2937] bg-[#111827] px-3 py-2">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-400">Alerts</span>
            <ChimeButton chime={chime} dark />
            <DesktopAlertButton dark />
          </div>
          <button
            type="button"
            onClick={showSoldOut}
            className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-[#1F2937] bg-[#111827] px-4 text-sm font-semibold text-slate-100 transition-colors hover:bg-slate-800"
          >
            <BanIcon />
            Sold out today
            <span className="rounded-md bg-slate-800 px-2 py-0.5 text-xs font-semibold tabular-nums text-slate-300">
              {soldOutCount}
            </span>
          </button>
          <p className="min-w-16 text-right leading-tight" aria-label="Time in Dhaka">
            <span className="block text-2xl font-bold tabular-nums text-slate-50">
              {clock === null ? '--:--' : DHAKA_TIME.format(clock)}
            </span>
            <span className="block text-xs uppercase tracking-wide text-slate-400">Dhaka</span>
          </p>
        </div>
      </div>

      <div className="grid items-start gap-6 px-4 py-6 sm:px-6 md:grid-cols-2 xl:grid-cols-3">
        <Column label="New orders" title="New" dot="bg-slate-400" count={newCount} empty="No new orders.">
          {optimistic.new.map((ticket) => (
            <TicketCard key={ticket.id} ticket={ticket} now={now} hidden={ticket.hidden}>
              <AcceptForm
                orderId={ticket.id}
                defaultEta={defaultEta}
                onAccept={(etaMinutes) =>
                  moveTicket({
                    type: 'accept',
                    orderId: ticket.id,
                    etaMinutes,
                    acceptedAt: new Date().toISOString(),
                  })
                }
                onReject={() => moveTicket({ type: 'remove', orderId: ticket.id })}
              />
            </TicketCard>
          ))}
        </Column>
        <Column
          label="Preparing"
          title="Preparing"
          dot="bg-blue-500"
          count={preparingCount}
          empty="Nothing cooking."
        >
          {optimistic.preparing.map((ticket) => (
            <TicketCard key={ticket.id} ticket={ticket} now={now} hidden={ticket.hidden}>
              <OrderActionButton
                action={markOrderReady.bind(null, ticket.id)}
                label="Mark ready"
                disabled={ticket.optimistic}
                onSubmit={() => moveTicket({ type: 'ready', orderId: ticket.id })}
                icon={<CheckIcon className="h-5 w-5" />}
                className="btn-action min-h-14 w-full !rounded-xl !text-lg"
                formClassName="w-full"
              />
            </TicketCard>
          ))}
        </Column>
        <Column
          label="Ready"
          title="Ready"
          dot="bg-emerald-500"
          count={readyCount}
          empty="Nothing waiting to be served."
        >
          {optimistic.ready.map((ticket) => (
            <TicketCard key={ticket.id} ticket={ticket} now={now} ready hidden={ticket.hidden}>
              <OrderActionButton
                action={markOrderServed.bind(null, ticket.id)}
                label="Mark served"
                disabled={ticket.optimistic}
                onSubmit={() => moveTicket({ type: 'remove', orderId: ticket.id })}
                icon={<UtensilsIcon className="h-5 w-5" />}
                className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl border border-slate-600 px-4 text-base font-semibold text-slate-100 transition-colors hover:bg-slate-800 disabled:opacity-50"
                formClassName="w-full"
              />
            </TicketCard>
          ))}
        </Column>
      </div>

      <div className="px-4 pb-6 sm:px-6">{children}</div>

      <footer className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[#1F2937] px-4 py-3 text-sm text-slate-400 sm:px-6">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="h-2 w-2 rounded-full bg-slate-400" />
          &lt; 10 min: Normal
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="h-2 w-2 rounded-full bg-amber-500" />
          &gt; 10 min: Amber
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="h-2 w-2 rounded-full bg-red-500" />
          &gt; 20 min: Red
        </span>
        <span className="ml-auto tabular-nums">Active tickets: {active} total</span>
        <button
          type="button"
          onClick={() => router.refresh()}
          className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#1F2937] bg-[#111827] px-3 font-medium text-slate-100 transition-colors hover:bg-slate-800"
        >
          <RefreshIcon />
          Sync
        </button>
      </footer>
    </div>
  )
}

function Column({
  label,
  title,
  dot,
  count,
  empty,
  children,
}: {
  label: string
  title: string
  dot: string
  count: number
  empty: string
  children: ReactNode
}) {
  return (
    <section aria-label={label} className="space-y-3">
      <h2 className="flex items-center gap-3 border-b border-[#1F2937] pb-3 text-xl font-semibold text-slate-50">
        <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${dot}`} />
        {title}
        <span className="ml-auto rounded-full border border-[#1F2937] bg-[#111827] px-2.5 py-0.5 text-sm font-medium tabular-nums text-slate-300">
          {count}
          <span className="sr-only"> tickets</span>
        </span>
      </h2>
      {count === 0 && <p className="text-sm text-slate-400">{empty}</p>}
      {children}
    </section>
  )
}

type Due = { text: string; overdue: boolean; label: string }

function dueInfo(ticket: Ticket, now: number): Due | null {
  if (ticket.status !== 'accepted' || !ticket.acceptedAt || ticket.etaMinutes === null) return null
  const left = remainingMs(ticket.acceptedAt, ticket.etaMinutes, now)
  if (left > 0) {
    const mins = Math.max(1, Math.round(left / 60_000))
    return {
      text: `ETA ${mins} min left`,
      overdue: false,
      label: `Due in ${mins} min`,
    }
  }
  return { text: 'Overdue', overdue: true, label: 'Due now' }
}

type TicketCardProps = {
  ticket: Ticket
  now: number | null
  ready?: boolean
  hidden?: boolean
  children: ReactNode
}

function TicketCard({ ticket, now, ready = false, hidden = false, children }: TicketCardProps) {
  const due = now === null ? null : dueInfo(ticket, now)
  const minutes = now === null ? null : elapsedMinutes(ticket.placedAt, now)
  const level = ready || minutes === null ? 'ok' : minutes >= 20 ? 'red' : minutes >= 10 ? 'amber' : 'ok'
  const chipTone = {
    ok: ready
      ? 'border-emerald-700 bg-emerald-950/50 text-emerald-300'
      : 'border-transparent bg-slate-800 text-slate-300',
    amber: 'border-amber-600 bg-amber-950/40 text-amber-300',
    red: 'border-red-600 bg-red-950/50 text-red-300',
  }[level]
  const border = level === 'red' ? 'border-2 border-red-700' : 'border border-[#1F2937]'
  return (
    <article
      aria-label={`Table ${ticket.tableLabel}, round ${ticket.roundNo}`}
      className={`${hidden ? 'hidden' : 'space-y-4 rounded-xl bg-[#111827] p-5'} ${border}`}
    >
      <header className="flex items-center gap-2 border-b border-[#1F2937] pb-4">
        <h3 className="flex items-center gap-2.5 text-3xl font-bold text-slate-50">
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
            className={`ml-auto inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-sm font-semibold tabular-nums ${chipTone}`}
          >
            {ready ? <TimerIcon /> : level === 'ok' ? <ClockIcon /> : <AlertIcon />}
            {minutes} min
          </p>
        )}
      </header>
      <OrderLines items={ticket.items} dark />
      {due && (
        <p
          className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-center text-sm font-semibold tabular-nums ${
            due.overdue ? 'border-red-900 bg-red-950/50 text-red-300' : 'border-blue-900 bg-blue-950/50 text-blue-300'
          }`}
        >
          {due.overdue ? <AlarmIcon /> : <HourglassIcon />}
          <span aria-hidden>{due.text}</span>
          <span className="sr-only">{due.label}</span>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </article>
  )
}

function AcceptForm({
  orderId,
  defaultEta,
  onAccept,
  onReject,
}: {
  orderId: string
  defaultEta: number
  onAccept: (etaMinutes: number) => void
  onReject: () => void
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(async (prev, form) => {
    onAccept(clampEta(Number(form.get('eta')) || defaultEta))
    return acceptOrder(orderId, prev, form)
  }, {})
  const [eta, setEta] = useState(String(defaultEta))
  const formId = `accept-${orderId}`
  const step = (delta: number) => setEta((value) => String(clampEta((Number(value) || defaultEta) + delta)))
  const stepBtn =
    'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#1F2937] bg-slate-800 text-slate-100 transition-colors hover:bg-slate-700'

  return (
    <div className="w-full space-y-3">
      <form id={formId} action={action} aria-label="Accept order">
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#1F2937] bg-[#0B1220] p-1.5">
          <button type="button" onClick={() => step(-ETA_STEP)} aria-label="−5 min" className={stepBtn}>
            <MinusIcon />
          </button>
          <label className="flex items-center justify-center gap-2 text-slate-100">
            <span className="sr-only">Wait (minutes)</span>
            <TimerIcon className="h-4 w-4 text-slate-400" />
            <input
              name="eta"
              type="number"
              inputMode="numeric"
              min={MIN_ETA}
              max={MAX_ETA}
              value={eta}
              onChange={(event) => setEta(event.currentTarget.value)}
              className="w-14 rounded-md bg-transparent py-1 text-center text-lg font-semibold tabular-nums text-slate-50 [appearance:textfield] focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 [&::-webkit-inner-spin-button]:appearance-none"
            />
            <span aria-hidden className="text-sm text-slate-400">
              min
            </span>
          </label>
          <button type="button" onClick={() => step(ETA_STEP)} aria-label="+5 min" className={stepBtn}>
            <PlusIcon />
          </button>
        </div>
      </form>
      <div className="flex flex-wrap items-center gap-2">
        <button form={formId} disabled={pending} className="btn-action min-h-14 flex-1 !rounded-xl !text-lg">
          <CheckIcon className="h-5 w-5" />
          Accept
        </button>
        <RejectOrderForm orderId={orderId} dark onReject={onReject} />
      </div>
      <FormMessage state={state} />
    </div>
  )
}
