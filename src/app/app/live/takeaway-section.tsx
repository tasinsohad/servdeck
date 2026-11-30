'use client'

import { useState } from 'react'
import { DialogBody, DialogFooter, FormDialog, useDialogTrigger } from '@/components/form-dialog'
import { Field } from '@/components/field'
import { PlusIcon } from '@/components/icons'
import { useMessage, useT } from '@/components/staff-text'
import { firstIssue } from '@/lib/forms'
import type { OpenTab } from '@/lib/orders/schemas'
import { parcelCustomerSchema } from '@/lib/orders/staff-order'
import { ParcelCard } from './parcel-card'
import { useTakeOrder } from './take-order'

/** Live tables → Takeaway: New takeaway and the open parcels (ready ones first; the page sorts them). */
export function TakeawaySection({ parcels, isManager }: { parcels: OpenTab[]; isManager: boolean }) {
  const t = useT()
  return (
    <section aria-label={t.takeaway.title} className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-ink">
          {t.takeaway.title}
          <span className="text-xs font-semibold normal-case tracking-normal text-neutral-600">
            {t.takeaway.openCount(parcels.length)}
          </span>
        </h2>
        <NewTakeaway />
      </div>
      {parcels.length === 0 ? (
        <p className="card p-4 text-sm text-neutral-500">{t.takeaway.noParcels}</p>
      ) : (
        <div className="grid items-start gap-3 md:grid-cols-2">
          {parcels.map((tab) => (
            <ParcelCard key={tab.id} tab={tab} isManager={isManager} />
          ))}
        </div>
      )}
    </section>
  )
}

/** Asks for the customer's name, optional phone and pickup time, then opens the staff menu picker. The parcel is
 * made with its first order (Place order), so a cancelled picker leaves nothing behind. */
function NewTakeaway() {
  const t = useT()
  const message = useMessage()
  const openTakeOrder = useTakeOrder()
  const dialog = useDialogTrigger()
  const [error, setError] = useState<string | null>(null)
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        disabled={!openTakeOrder}
        onClick={(event) => {
          setError(null)
          dialog.show(event.currentTarget)
        }}
        className="btn min-h-10"
      >
        <PlusIcon className="h-4 w-4" />
        {t.takeaway.newTakeaway}
      </button>
      {dialog.open && (
        <FormDialog title={t.takeaway.newTakeaway} description={t.takeaway.newHint} onClose={dialog.close} opener={dialog.opener}>
          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(event) => {
              event.preventDefault()
              const form = new FormData(event.currentTarget)
              const parsed = parcelCustomerSchema.safeParse({
                name: String(form.get('name') ?? ''),
                phone: String(form.get('phone') ?? ''),
                pickupTime: String(form.get('pickupTime') ?? ''),
              })
              if (!parsed.success) {
                setError(firstIssue(parsed.error))
                return
              }
              const opener = dialog.opener
              dialog.close()
              if (opener && openTakeOrder) {
                openTakeOrder(
                  { target: { kind: 'takeaway', customer: parsed.data }, name: `${t.takeaway.newTakeaway} · ${parsed.data.name}` },
                  opener,
                )
              }
            }}
          >
            <DialogBody>
              <Field label={t.takeaway.customerName} name="name" required maxLength={60} autoComplete="off" />
              <Field label={t.takeaway.customerPhone} name="phone" type="tel" inputMode="tel" maxLength={20} autoComplete="off" />
              <Field label={t.takeaway.pickupTime} name="pickupTime" type="time" />
            </DialogBody>
            <DialogFooter
              message={
                error ? (
                  <p role="alert" className="text-sm font-medium text-red-700">
                    {message(error)}
                  </p>
                ) : undefined
              }
            >
              <button type="button" onClick={dialog.close} className="btn-secondary min-h-11">
                {t.common.cancel}
              </button>
              <button type="submit" className="btn min-h-11">
                {t.takeaway.next}
              </button>
            </DialogFooter>
          </form>
        </FormDialog>
      )}
    </>
  )
}
