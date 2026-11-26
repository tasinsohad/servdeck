'use client'

import { useActionState } from 'react'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import { formatTaka } from '@/lib/money'
import type { OpenTab, TabOrder } from '@/lib/orders/schemas'
import { STAFF_STATUS_LABEL, canCloseTab, tabTotal } from '@/lib/orders/status'
import { closeTab, confirmOrder, markOrderServed } from '../orders/actions'
import { OrderActionButton } from '../orders/order-action-button'
import { OrderLines } from '../orders/order-lines'
import { RejectOrderForm } from '../orders/reject-order-form'

/** One open table: its rounds, what needs doing, the bill and "Mark paid & close table". */
export function TabCard({ tab }: { tab: OpenTab }) {
  const [state, action, pending] = useActionState<FormState, FormData>(closeTab.bind(null, tab.id), {})
  const total = tabTotal(tab.orders)
  const closable = canCloseTab(tab.orders)
  const waiting = tab.orders.some((order) => order.status === 'pending_confirm')

  return (
    <section
      aria-label={`Table ${tab.tableLabel}`}
      className={`space-y-3 rounded-lg border p-4 ${waiting ? 'border-amber-500 ring-2 ring-amber-300' : ''}`}
    >
      <header className="flex flex-wrap items-baseline gap-3">
        <h2 className="text-lg font-semibold">Table {tab.tableLabel}</h2>
        {waiting && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-sm text-amber-900">New table — confirm</span>
        )}
        <p className="ml-auto text-lg font-semibold">{formatTaka(total)}</p>
      </header>
      {tab.orders.map((order) => (
        <RoundRow key={order.id} order={order} />
      ))}
      <form action={action}>
        <ConfirmSubmit
          message={`Mark Table ${tab.tableLabel} paid (${formatTaka(total)}) and close it?`}
          disabled={!closable || pending}
          className="btn"
        >
          Mark paid & close table
        </ConfirmSubmit>
      </form>
      {!closable && <p className="text-sm text-neutral-600">Serve or reject every order before closing the table.</p>}
      <FormMessage state={state} />
    </section>
  )
}

function RoundRow({ order }: { order: TabOrder }) {
  return (
    <article aria-label={`Round ${order.roundNo}`} className="space-y-2 border-t pt-3">
      <div className="flex items-baseline gap-2">
        <h3 className="font-medium">Round {order.roundNo}</h3>
        <span className="text-sm">{STAFF_STATUS_LABEL[order.status]}</span>
        <span className={`ml-auto text-sm ${order.status === 'rejected' ? 'text-neutral-500 line-through' : ''}`}>
          {formatTaka(order.total)}
        </span>
      </div>
      {order.rejectReason && <p className="text-sm text-red-700">Reason: {order.rejectReason}</p>}
      <OrderLines items={order.items} />
      {order.status === 'pending_confirm' && (
        <div className="flex flex-wrap items-start gap-2">
          <OrderActionButton action={confirmOrder.bind(null, order.id)} label="Confirm" />
          <RejectOrderForm orderId={order.id} />
        </div>
      )}
      {order.status === 'ready' && (
        <OrderActionButton action={markOrderServed.bind(null, order.id)} label="Mark served" />
      )}
    </article>
  )
}
