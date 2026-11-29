'use client'

import Image from 'next/image'
import { useActionState, useState } from 'react'
import { savePaymentMethod, uploadPaymentQr } from './actions'
import { Checkbox, Field, Select } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { PhotoPicker } from '@/components/photo-picker'
import { useT } from '@/components/staff-text'
import { ACCOUNT_TYPES, PHONE_ACCOUNT_METHODS, QR_METHODS, type MethodSetting } from '@/lib/bill/payments'
import { formKey, type FormState } from '@/lib/forms'
import { IMAGE_ERRORS, MAX_IMAGE_BYTES, QR_IMAGE } from '@/lib/images'

export type MethodView = MethodSetting & { qrUrl: string | null }

function MethodRow({ initial }: { initial: MethodView }) {
  const t = useT()
  const name = t.bill.methods[initial.method]
  const phone = PHONE_ACCOUNT_METHODS.includes(initial.method)
  const hasQr = QR_METHODS.includes(initial.method)
  const [file, setFile] = useState<File | null>(null)
  const [removeQr, setRemoveQr] = useState(false)

  // A new QR image is uploaded first; its path then goes to the database with the rest of the row.
  async function submit(prev: FormState, form: FormData): Promise<FormState> {
    const chosen = file
    const removing = removeQr
    setFile(null)
    setRemoveQr(false)
    if (chosen) {
      if (chosen.size > MAX_IMAGE_BYTES) return { error: IMAGE_ERRORS.tooBig }
      const upload = new FormData()
      upload.set('photo', chosen)
      const uploaded = await uploadPaymentQr(upload)
      if ('error' in uploaded) return { error: uploaded.error }
      form.set('qrPath', uploaded.path)
    } else if (removing) {
      form.set('qrPath', '')
    }
    return savePaymentMethod(prev, form)
  }

  const [state, formAction, pending] = useActionState<FormState, FormData>(submit, {})
  const v = state.values
  const savedType = v ? v.accountType : (initial.accountType ?? '')
  return (
    <form
      key={formKey(state, initial)}
      action={formAction}
      aria-label={t.bill.methodFormLabel(name)}
      className="space-y-3 rounded-lg border border-line bg-mist/50 p-3"
    >
      <input type="hidden" name="method" value={initial.method} />
      <input type="hidden" name="qrPath" value={v ? (v.qrPath ?? '') : (initial.qrPath ?? '')} />
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-ink">{name}</h3>
        <Checkbox
          label={t.bill.methodOn}
          name="enabled"
          defaultChecked={v ? v.enabled === 'on' : initial.enabled}
        />
      </div>
      {phone && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Field
              label={t.bill.accountNumber}
              name="accountNumber"
              type="tel"
              inputMode="tel"
              maxLength={20}
              defaultValue={v?.accountNumber ?? initial.accountNumber}
            />
            <p className="mt-1 text-sm text-muted">{t.bill.accountNumberHint}</p>
          </div>
          <Select
            label={t.bill.accountType}
            name="accountType"
            defaultValue={savedType}
            options={[
              { value: '', label: t.bill.accountTypeNone },
              ...ACCOUNT_TYPES.map((type) => ({ value: type, label: t.bill.accountTypes[type] })),
            ]}
          />
        </div>
      )}
      {hasQr && (
        <div className="space-y-2">
          {initial.qrUrl && !removeQr && (
            <Image
              src={initial.qrUrl}
              alt={t.bill.qrSaved(name)}
              width={96}
              height={96}
              unoptimized
              className="h-24 w-24 rounded-lg border border-line bg-white object-contain"
            />
          )}
          <PhotoPicker label={t.bill.qrImage} shrink={QR_IMAGE} fit="contain" onChoose={setFile} />
          <p className="text-sm text-muted">{t.bill.qrHint}</p>
          {initial.qrUrl && !removeQr && !file && (
            <button type="button" className="btn-secondary" onClick={() => setRemoveQr(true)}>
              {t.bill.removeQr}
            </button>
          )}
        </div>
      )}
      <FormMessage state={state} />
      <button disabled={pending} className="btn-action">{t.bill.saveMethod}</button>
    </form>
  )
}

export function PaymentMethods({ methods }: { methods: MethodView[] }) {
  return (
    <div className="space-y-3">
      {methods.map((method) => (
        <MethodRow key={method.method} initial={method} />
      ))}
    </div>
  )
}
