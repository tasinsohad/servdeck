'use client'

import { useActionState } from 'react'
import { updateBillSettings } from './actions'
import { Field, Checkbox } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { useT } from '@/components/staff-text'
import { formKey, type FormState } from '@/lib/forms'

export type BillSettingsInitial = {
  vatEnabled: boolean
  vatRate: string
  vatInclusive: boolean
  serviceEnabled: boolean
  serviceRate: string
  address: string
  phone: string
  bin: string
  footer: string
}

export function BillSettingsForm({ initial }: { initial: BillSettingsInitial }) {
  const t = useT()
  const [state, formAction, pending] = useActionState<FormState, FormData>(updateBillSettings, {})
  const v = state.values
  const vatInclusive = v ? v.vatMode === 'inclusive' : initial.vatInclusive
  return (
    <form key={formKey(state, initial)} action={formAction} aria-label={t.bill.formLabel} className="space-y-5">
      <div className="space-y-3 rounded-lg border border-line bg-mist/50 p-3">
        <Checkbox
          label={t.bill.vatOn}
          name="vatEnabled"
          defaultChecked={v ? v.vatEnabled === 'on' : initial.vatEnabled}
        />
        <div>
          <Field
            label={t.bill.vatRate}
            name="vatRate"
            inputMode="decimal"
            defaultValue={v?.vatRate ?? initial.vatRate}
          />
          <p className="mt-1 text-sm text-muted">{t.bill.vatRateHint}</p>
        </div>
        <fieldset className="space-y-1">
          <legend className="mb-1 text-sm font-medium text-neutral-700">{t.bill.vatModeLabel}</legend>
          <label className="flex min-h-9 items-center gap-2.5 text-sm text-ink">
            <input type="radio" name="vatMode" value="inclusive" defaultChecked={vatInclusive} />
            <span>{t.bill.vatIncluded}</span>
          </label>
          <label className="flex min-h-9 items-center gap-2.5 text-sm text-ink">
            <input type="radio" name="vatMode" value="on_top" defaultChecked={!vatInclusive} />
            <span>{t.bill.vatOnTop}</span>
          </label>
        </fieldset>
      </div>
      <div className="space-y-3 rounded-lg border border-line bg-mist/50 p-3">
        <Checkbox
          label={t.bill.serviceOn}
          name="serviceEnabled"
          defaultChecked={v ? v.serviceEnabled === 'on' : initial.serviceEnabled}
        />
        <div>
          <Field
            label={t.bill.serviceRate}
            name="serviceRate"
            inputMode="decimal"
            defaultValue={v?.serviceRate ?? initial.serviceRate}
          />
          <p className="mt-1 text-sm text-muted">{t.bill.serviceRateHint}</p>
        </div>
      </div>
      <h3 className="text-sm font-semibold text-ink">{t.bill.billDetails}</h3>
      <div>
        <Field label={t.bill.address} name="address" maxLength={160} defaultValue={v?.address ?? initial.address} />
        <p className="mt-1 text-sm text-muted">{t.bill.addressHint}</p>
      </div>
      <div>
        <Field label={t.bill.phone} name="phone" type="tel" maxLength={40} defaultValue={v?.phone ?? initial.phone} />
        <p className="mt-1 text-sm text-muted">{t.bill.phoneHint}</p>
      </div>
      <div>
        <Field label={t.bill.bin} name="bin" maxLength={40} defaultValue={v?.bin ?? initial.bin} />
        <p className="mt-1 text-sm text-muted">{t.bill.binHint}</p>
      </div>
      <div>
        <Field label={t.bill.footer} name="footer" maxLength={120} defaultValue={v?.footer ?? initial.footer} />
        <p className="mt-1 text-sm text-muted">{t.bill.footerHint}</p>
      </div>
      <FormMessage state={state} />
      <button disabled={pending} className="btn-action">{t.bill.save}</button>
    </form>
  )
}
