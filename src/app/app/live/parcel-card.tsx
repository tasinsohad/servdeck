'use client'

import { useActionState, useOptimistic } from 'react'
import { useStaffLang, useT } from '@/components/staff-text'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import { DialogBody, DialogFooter, FormDialog, useDialogTrigger } from '@/components/form-dialog'
import { Field } from '@/components/field'
import type { FormState } from '@/lib/forms'
import { staffDateFormat } from '@/lib/i18n/staff'
import { formatTaka } from '@/lib/money'
import { tabName } from '@/lib/orders/labels'
import { parcelState, type ParcelState } from '@/lib/orders/parcels'
import type { OpenTab } from '@/lib/orders/schemas'
import { hasPayableOrders, tabTotal } from '@/lib/orders/status'
import { closeParcelUnpaid, closeTabUnpaid, handOverParcel } from '../orders/actions'
import { PrintBillButton } from '../bills/print-bill-button'
import { useOpenBill } from './bill-panel'
import { RoundRow, reduceTabOrders, type OptimisticOrder, type OrderOptimisticAction } from './tab-card'
import { useTakeOrder } from './take-order'

const STATE_CHIP: Record<ParcelState, string> = {
  empty: 'bg-mist text-neutral-700',
  waiting: 'bg-amber-50 text-amber-800',
  kitchen: 'bg-blue-50 text-blue-700',
  ready: 'bg-brand-tint text-brand-strong',
  handed_over: 'bg-mist text-neutral-700',
}

/**
 * One takeaway parcel: its rounds, Take order (until paid), Take payment (before or after it is ready), Handed over
 * (once ready), and closing without payment. It closes once paid and handed over.
 */
export function ParcelCard({ tab, isManager }: { tab: OpenTab; isManager: boolean }) {
  const t = useT()
  const lang = useStaffLang()
  const openBill = useOpenBill()
  const openTakeOrder = useTakeOrder()
  const [orders, applyOrderAction] = useOptimistic<OptimisticOrder[], OrderOptimisticAction>(tab.orders, reduceTabOrders)
  const [handState, handAction, handing] = useActionState<FormState, FormData>(handOverParcel.bind(null, tab.id), {})
  const [emptyState, emptyAction, closingEmpty] = useActionState<FormState, FormData>(closeTabUnpaid.bind(null, tab.id), {})
  const parcel = tab.parcel
  if (!parcel) return null

  const name = tabName(t, tab)
  const state = parcelState({ orders, parcel })
  const payable = hasPayableOrders(orders)
  const busy = orders.some((order) => order.optimistic)
  const billNo = parcel.billNo
  const stateText: Record<ParcelState, string> = {
    empty: t.takeaway.noOrder,
    waiting: t.takeaway.waiting,
    kitchen: t.takeaway.inKitchen,
    ready: t.takeaway.ready,
    handed_over: t.takeaway.handedOver,
  }
  const time = staffDateFormat(lang, { hour: '2-digit', minute: '2-digit' })
  const details = [
    parcel.customerPhone,
    parcel.pickupAt ? t.takeaway.pickupAt(time.format(new Date(parcel.pickupAt))) : null,
    parcel.fromCounter ? t.takeaway.fromCounter : null,
  ].filter((part): part is string => !!part)

  return (
    <section aria-label={name} className={`card space-y-3 p-4 ${state === 'ready' ? 'border-emerald-400 ring-1 ring-emerald-200' : ''}`}>
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="flex h-10 min-w-10 shrink-0 items-center justify-center rounded-lg border border-line bg-mist px-2 text-base font-bold text-ink"
        >
          {tab.tableLabel}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-ink">{name}</h3>
          {details.length > 0 && <p className="text-sm text-neutral-600">{details.join(' · ')}</p>}
          <div className="mt-1 flex flex-wrap gap-1.5">
            <span className={`chip ${STATE_CHIP[state]}`}>{stateText[state]}</span>
            <span className={`chip ${billNo !== null ? 'bg-brand-tint text-brand-strong' : 'bg-mist text-neutral-700'}`}>
              {billNo !== null ? t.takeaway.paid(billNo) : t.takeaway.notPaid}
            </span>
          </div>
        </div>
        <span className="text-sm font-semibold tabular-nums text-ink">{formatTaka(tabTotal(orders))}</span>
      </div>
      {orders.map((order) => (
        <RoundRow key={order.id} order={order} onAction={applyOrderAction} />
      ))}
      <div className="flex flex-wrap gap-2">
        {billNo === null && openTakeOrder && (
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={(event) => openTakeOrder({ target: { kind: 'tab', sessionId: tab.id }, name }, event.currentTarget)}
            className="btn-secondary min-h-11"
          >
            {t.takeOrder.takeOrder}
          </button>
        )}
        {billNo === null && payable && (
          <button
            type="button"
            aria-haspopup="dialog"
            disabled={busy || !openBill}
            onClick={(event) => openBill?.(tab, event.currentTarget)}
            className="btn min-h-11"
          >
            {t.live.takePayment}
          </button>
        )}
        {payable && <PrintBillButton sessionId={tab.id} label={t.bill.printBill} className="btn-secondary min-h-11" />}
        {state === 'ready' && (
          <form action={handAction}>
            <ConfirmSubmit message={t.takeaway.handOverConfirm(name)} disabled={handing || busy} className="btn-action min-h-11">
              {t.takeaway.handedOver}
            </ConfirmSubmit>
          </form>
        )}
        {isManager && payable && billNo === null && <NoShowClose tabId={tab.id} name={name} disabled={busy} />}
        {!payable && (
          <form action={emptyAction}>
            <ConfirmSubmit message={t.takeaway.closeEmptyConfirm(name)} disabled={closingEmpty || busy} className="btn-secondary min-h-11">
              {t.takeaway.closeNoShow}
            </ConfirmSubmit>
          </form>
        )}
      </div>
      {state === 'handed_over' && billNo === null && <p className="text-sm text-neutral-600">{t.takeaway.closeWhenPaid}</p>}
      <FormMessage state={handState} />
      {!payable && <FormMessage state={emptyState} />}
    </section>
  )
}

/** A no-show (managers): close a parcel with something to pay, with a reason. Rounds in the kitchen are cancelled. */
function NoShowClose({ tabId, name, disabled }: { tabId: string; name: string; disabled: boolean }) {
  const t = useT()
  const dialog = useDialogTrigger()
  const [state, action, closing] = useActionState<FormState, FormData>(closeParcelUnpaid.bind(null, tabId), {})
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={(event) => dialog.show(event.currentTarget)}
        className="btn-secondary min-h-11"
      >
        {t.takeaway.closeNoShow}
      </button>
      {dialog.open && (
        <FormDialog title={t.takeaway.noShowTitle(name)} description={t.takeaway.noShowHint} onClose={dialog.close} opener={dialog.opener}>
          <form action={action} className="flex min-h-0 flex-1 flex-col">
            <DialogBody>
              <Field
                label={t.takeaway.noShowReason}
                name="reason"
                required
                minLength={3}
                maxLength={140}
                autoComplete="off"
                defaultValue={state.values?.reason ?? ''}
              />
              <p className="text-sm text-muted">{t.takeaway.noShowReasonHint}</p>
            </DialogBody>
            <DialogFooter message={<FormMessage state={state} />}>
              <button type="button" onClick={dialog.close} className="btn-secondary min-h-11">
                {t.common.cancel}
              </button>
              <button type="submit" disabled={closing} className="btn-danger min-h-11">
                {t.takeaway.closeNoShow}
              </button>
            </DialogFooter>
          </form>
        </FormDialog>
      )}
    </>
  )
}
