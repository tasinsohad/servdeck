'use client'

import { useActionState } from 'react'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import { formatTaka } from '@/lib/money'
import type { OpenTab, TabOrder } from '@/lib/orders/schemas'
import { STAFF_STATUS_LABEL, canCloseTab, formatOrderNo, hasPayableOrders, tabTotal } from '@/lib/orders/status'
import { closeTab, closeTabUnpaid, confirmOrder, markOrderServed } from '../orders/actions'
import { OrderActionButton } from '../orders/order-action-button'
import { OrderLines } from '../orders/order-lines'
import { RejectOrderForm } from '../orders/reject-order-form'

/** One open table: its rounds, what needs doing, the bill and "Mark paid & close table". */
export function TabCard({ tab }: { tab: OpenTab }) {
  const [paidState, paidAction, closingPaid] = useActionState<FormState, FormData>(closeTab.bind(null, tab.id), {})
  const [unpaidState, unpaidAction, closingUnpaid] = useActionState<FormState, FormData>(
    closeTabUnpaid.bind(null, tab.id),
    {},
  )
  const total = tabTotal(tab.orders)
  const closable = canCloseTab(tab.orders)
  const payable = hasPayableOrders(tab.orders)
  const waiting = tab.orders.some((order) => order.status === 'pending_confirm')

  return (
    <section
      aria-label={`Table ${tab.tableLabel}`}
      className={`card space-y-3 p-4 ${waiting ? 'border-amber-400 ring-1 ring-amber-300' : ''}`}
    >
      <header className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold text-ink">
          <span className="sr-only">Table </span>
          <span
            className={`inline-flex min-w-10 items-center justify-center rounded-lg px-2 py-1 ${waiting ? 'bg-amber-50 text-amber-900' : 'bg-mist text-ink'}`}
          >
            {tab.tableLabel}
          </span>
        </h2>
        {waiting && <span className="chip bg-amber-50 text-amber-800">New table — confirm</span>}
        <p className="ml-auto text-lg font-semibold tabular-nums text-ink">{formatTaka(total)}</p>
      </header>
      {tab.orders.map((order) => (
        <RoundRow key={order.id} order={order} />
      ))}
      {tab.orders.length === 0 && <p className="text-sm text-neutral-500">No orders yet.</p>}
      {payable ? (
        <form action={paidAction}>
          <ConfirmSubmit
            message={`Mark Table ${tab.tableLabel} paid (${formatTaka(total)}) and close it?`}
            disabled={!closable || closingPaid}
            className="btn min-h-11 w-full sm:w-auto"
          >
            Mark paid & close table
          </ConfirmSubmit>
        </form>
      ) : (
        <form action={unpaidAction}>
          <ConfirmSubmit
            message={`Close Table ${tab.tableLabel} without payment? Nothing on it is to be paid for.`}
            disabled={closingUnpaid}
            className="btn-secondary min-h-11 w-full sm:w-auto"
          >
            Close without payment
          </ConfirmSubmit>
        </form>
      )}
      {payable && !closable && (
        <p className="text-sm text-neutral-500">Serve or reject every order before closing the table.</p>
      )}
      <FormMessage state={payable ? paidState : unpaidState} />
    </section>
  )
}

const STATUS_CHIP: Record<string, string> = {
  pending_confirm: 'bg-amber-50 text-amber-800',
  placed: 'bg-mist text-neutral-700',
  accepted: 'bg-blue-50 text-blue-700',
  ready: 'bg-brand-tint text-brand-strong',
  served: 'bg-mist text-neutral-600',
  rejected: 'bg-red-50 text-red-700',
}

function RoundRow({ order }: { order: TabOrder }) {
  return (
    <article aria-label={`Round ${order.roundNo}`} className="space-y-2 border-t border-line pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-ink">Round {order.roundNo}</h3>
        <span className="text-sm font-semibold tabular-nums text-neutral-600">· {formatOrderNo(order.orderNo)}</span>
        <span className={`chip ${STATUS_CHIP[order.status] ?? 'bg-mist text-neutral-700'}`}>
          {STAFF_STATUS_LABEL[order.status]}
        </span>
        <span
          className={`ml-auto text-sm tabular-nums ${order.status === 'rejected' ? 'text-neutral-500 line-through' : 'text-ink'}`}
        >
          {formatTaka(order.total)}
        </span>
      </div>
      {order.rejectReason && <p className="text-sm text-red-700">Reason: {order.rejectReason}</p>}
      <OrderLines items={order.items} />
      {order.status === 'pending_confirm' && (
        <div className="flex flex-wrap items-center gap-2">
          <OrderActionButton
            action={confirmOrder.bind(null, order.id)}
            label="Confirm"
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-amber-500 bg-white px-4 text-sm font-semibold text-amber-800 transition-colors hover:bg-amber-50 disabled:opacity-50"
          />
          <RejectOrderForm orderId={order.id} />
        </div>
      )}
      {order.status === 'ready' && (
        <OrderActionButton
          action={markOrderServed.bind(null, order.id)}
          label="Mark served"
          className="btn-action min-h-11 w-full sm:w-auto"
        />
      )}
    </article>
  )
}
