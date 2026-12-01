'use client'

import { useActionState, useId, useOptimistic, useState } from 'react'
import { ChevronDownIcon, LockIcon, UnlockIcon } from '@/components/icons'
import { useT } from '@/components/staff-text'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import { DialogBody, DialogFooter, FormDialog, useDialogTrigger } from '@/components/form-dialog'
import { Field } from '@/components/field'
import type { FormState } from '@/lib/forms'
import { formatTaka } from '@/lib/money'
import type { OpenTab, TabOrder } from '@/lib/orders/schemas'
import { canCloseTab, formatOrderNo, hasPayableOrders, tabTotal } from '@/lib/orders/status'
import { tabName } from '@/lib/orders/labels'
import { closeTabUnpaid, closeWalkout, confirmOrder, markOrderServed, unlockSessionOrdering } from '../orders/actions'
import { OrderActionButton } from '../orders/order-action-button'
import { OrderLines } from '../orders/order-lines'
import { RejectOrderForm } from '../orders/reject-order-form'
import { PrintBillButton } from '../bills/print-bill-button'
import { useOpenBill } from './bill-panel'
import { useTakeOrder } from './take-order'

export type OptimisticOrder = TabOrder & { optimistic?: boolean }
export type OrderOptimisticAction = { type: 'confirm' | 'served' | 'reject'; id: string }

export function reduceTabOrders(state: OptimisticOrder[], action: OrderOptimisticAction): OptimisticOrder[] {
  const nextStatus = action.type === 'confirm' ? 'placed' : action.type === 'served' ? 'served' : 'rejected'
  return state.map((order) => (order.id === action.id ? { ...order, status: nextStatus, optimistic: true } : order))
}

/** One open table: its rounds, what needs doing, the bill and "Take payment" (the bill panel). */
export function TabCard({ tab, isManager = false }: { tab: OpenTab; isManager?: boolean }) {
  const t = useT()
  const openBill = useOpenBill()
  const openTakeOrder = useTakeOrder()
  const name = tabName(t, tab)
  const [unpaidState, unpaidAction, closingUnpaid] = useActionState<FormState, FormData>(
    closeTabUnpaid.bind(null, tab.id),
    {},
  )
  const [orders, applyOrderAction] = useOptimistic<OptimisticOrder[], OrderOptimisticAction>(tab.orders, reduceTabOrders)
  const hasOptimistic = orders.some((order) => order.optimistic)
  const total = tabTotal(orders)
  const closable = canCloseTab(orders)
  const payable = hasPayableOrders(orders)
  const waiting = orders.some((order) => order.status === 'pending_confirm')
  const ready = orders.some((order) => order.status === 'ready')
  const cooking = orders.some((order) => order.status === 'accepted' || order.status === 'placed')
  const [chosen, setChosen] = useState<boolean | null>(null)
  const bodyId = useId()
  const idleLocked = Boolean(tab.orderingLocked)
  const repeatVisits = (tab.maxGuestVisits ?? 0) >= 2 ? tab.maxGuestVisits! : null
  // Rows that need the waiter (or are idle-locked / closable) open by themselves; a tap overrides that.
  const open = chosen ?? (waiting || ready || closable || !payable || idleLocked)
  const rounds = orders.length
  const status = waiting
    ? { text: t.live.newTableConfirm, cls: 'bg-amber-50 text-amber-800' }
    : ready
      ? { text: t.live.readyToServe, cls: 'bg-brand-tint text-brand-strong' }
      : cooking
        ? { text: t.live.preparingInKitchen, cls: 'bg-blue-50 text-blue-700' }
        : { text: t.live.allServed, cls: 'bg-mist text-neutral-700' }
  const action = waiting
    ? { text: t.live.confirm, cls: 'border border-amber-500 bg-white text-amber-800' }
    : payable && closable
      ? { text: t.live.takePayment, cls: 'bg-ink text-white' }
      : !payable
        ? { text: t.live.closeShort, cls: 'border border-line bg-white text-ink' }
        : null

  return (
    <section
      aria-label={t.common.table(tab.tableLabel)}
      className={`card overflow-hidden ${waiting ? 'border-amber-400 ring-1 ring-amber-300' : ''}`}
    >
      <h2 className="text-base font-semibold text-ink">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setChosen(!open)}
          className="flex min-h-16 w-full items-center gap-3 p-3 text-left hover:bg-mist/60"
        >
          <span
            aria-hidden
            className={`flex h-10 min-w-10 shrink-0 items-center justify-center rounded-lg border px-2 text-base font-bold ${waiting ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-line bg-mist text-ink'}`}
          >
            {tab.tableLabel}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-ink">
              {t.common.table(tab.tableLabel)}
              <span className="font-normal text-neutral-600">
                {' '}
                · {t.live.roundsCount(rounds)} ·{' '}
              </span>
              <span className="tabular-nums">{t.live.cardSubtotal(formatTaka(total))}</span>
            </span>
            <span className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className={`chip ${status.cls}`}>{status.text}</span>
              {idleLocked && (
                <span className="chip bg-amber-50 text-amber-800">
                  <LockIcon className="h-3 w-3" />
                  {t.live.idleLockedBadge}
                </span>
              )}
              {repeatVisits && (
                <span className="chip bg-brand-tint text-brand-strong">{t.live.repeatGuestBadge(repeatVisits)}</span>
              )}
            </span>
          </span>
          {action && (
            <span
              aria-hidden
              className={`hidden shrink-0 rounded-lg px-3 py-2 text-sm font-semibold min-[420px]:inline-block ${action.cls}`}
            >
              {action.text}
            </span>
          )}
          <ChevronDownIcon className={`h-5 w-5 shrink-0 text-neutral-500 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </h2>
      <div
        id={bodyId}
        inert={!open}
        className={open ? 'space-y-3 border-t border-line p-4' : 'max-h-0 overflow-hidden'}
      >
      {orders.map((order) => (
        <RoundRow key={order.id} order={order} onAction={applyOrderAction} />
      ))}
      {orders.length === 0 && <p className="text-sm text-neutral-500">{t.live.noOrders}</p>}
      {idleLocked && (
        <OrderActionButton
          action={unlockSessionOrdering.bind(null, tab.id)}
          label={t.live.unlockOrdering}
          className="btn-secondary min-h-11 w-full sm:w-auto"
          icon={<UnlockIcon className="h-4 w-4" />}
        />
      )}
      {openTakeOrder && (
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={(event) => openTakeOrder({ target: { kind: 'tab', sessionId: tab.id }, name }, event.currentTarget)}
          className="btn-secondary min-h-11 w-full sm:w-auto"
        >
          {t.takeOrder.takeOrder}
        </button>
      )}
      {payable ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-haspopup="dialog"
            disabled={!closable || hasOptimistic || !openBill}
            onClick={(event) => openBill?.(tab, event.currentTarget)}
            className="btn min-h-11 w-full sm:w-auto"
          >
            {t.live.takePayment}
          </button>
          {orders.some((order) => order.status !== 'rejected') && (
            <PrintBillButton sessionId={tab.id} label={t.bill.printBill} className="btn-secondary min-h-11 w-full sm:w-auto" />
          )}
          {/* Walk-outs: only a manager closes a table with served orders without payment. */}
          {isManager && closable && <WalkoutClose tabId={tab.id} tableLabel={tab.tableLabel} disabled={hasOptimistic} />}
        </div>
      ) : (
        <form action={unpaidAction}>
          <ConfirmSubmit
            message={t.live.closeUnpaidConfirm(tab.tableLabel)}
            disabled={hasOptimistic || closingUnpaid}
            className="btn-secondary min-h-11 w-full sm:w-auto"
          >
            {t.live.closeWithoutPayment}
          </ConfirmSubmit>
        </form>
      )}
      {payable && !closable && (
        <p className="text-sm text-neutral-500">{t.live.serveFirst}</p>
      )}
      {!payable && <FormMessage state={unpaidState} />}
      </div>
    </section>
  )
}

/** "Close without payment" for a served tab (guests left without paying): a manager gives a reason; no bill. */
function WalkoutClose({ tabId, tableLabel, disabled }: { tabId: string; tableLabel: string; disabled: boolean }) {
  const t = useT()
  const dialog = useDialogTrigger()
  const [state, action, closing] = useActionState<FormState, FormData>(closeWalkout.bind(null, tabId), {})
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={(event) => dialog.show(event.currentTarget)}
        className="btn-secondary min-h-11 w-full sm:w-auto"
      >
        {t.live.closeWithoutPayment}
      </button>
      {dialog.open && (
        <FormDialog title={t.live.walkoutTitle(tableLabel)} description={t.live.walkoutHint} onClose={dialog.close} opener={dialog.opener}>
          <form action={action} className="flex min-h-0 flex-1 flex-col">
            <DialogBody>
              <Field
                label={t.live.walkoutReason}
                name="reason"
                required
                minLength={3}
                maxLength={140}
                autoComplete="off"
                defaultValue={state.values?.reason ?? ''}
              />
              <p className="text-sm text-muted">{t.live.walkoutReasonHint}</p>
            </DialogBody>
            <DialogFooter message={<FormMessage state={state} />}>
              <button type="button" onClick={dialog.close} className="btn-secondary min-h-11">
                {t.common.cancel}
              </button>
              <button type="submit" disabled={closing} className="btn-danger min-h-11">
                {t.live.closeWithoutPayment}
              </button>
            </DialogFooter>
          </form>
        </FormDialog>
      )}
    </>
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

export function RoundRow({
  order,
  onAction,
}: {
  order: OptimisticOrder
  onAction: (action: OrderOptimisticAction) => void
}) {
  const t = useT()
  return (
    <article aria-label={t.common.round(order.roundNo)} className="space-y-2 border-t border-line pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-ink">{t.common.round(order.roundNo)}</h3>
        <span className="text-sm font-semibold tabular-nums text-neutral-600">· {formatOrderNo(order.orderNo)}</span>
        <span className={`chip ${STATUS_CHIP[order.status] ?? 'bg-mist text-neutral-700'}`}>
          {t.orders.status[order.status]}
        </span>
        <span
          className={`ml-auto text-sm tabular-nums ${order.status === 'rejected' ? 'text-neutral-500 line-through' : 'text-ink'}`}
        >
          {formatTaka(order.total)}
        </span>
      </div>
      {order.rejectReason && <p className="text-sm text-red-700">{t.live.reason(order.rejectReason)}</p>}
      <OrderLines items={order.items} />
      {order.status === 'pending_confirm' && (
        <div className="flex flex-wrap items-center gap-2">
          <OrderActionButton
            action={confirmOrder.bind(null, order.id)}
            label={t.live.confirm}
            onSubmit={() => onAction({ type: 'confirm', id: order.id })}
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-amber-500 bg-white px-4 text-sm font-semibold text-amber-800 transition-colors hover:bg-amber-50 disabled:opacity-50"
          />
          <RejectOrderForm orderId={order.id} onReject={() => onAction({ type: 'reject', id: order.id })} />
        </div>
      )}
      {order.status === 'ready' && (
        <OrderActionButton
          action={markOrderServed.bind(null, order.id)}
          label={t.live.markServed}
          onSubmit={() => onAction({ type: 'served', id: order.id })}
          className="btn-action min-h-11 w-full sm:w-auto"
        />
      )}
    </article>
  )
}
