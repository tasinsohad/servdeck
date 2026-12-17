'use client'

import { useActionState } from 'react'
import { updateSettings } from './actions'
import { Field, Checkbox, Select } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { useMessage, useT } from '@/components/staff-text'
import { formKey, type FormState } from '@/lib/forms'
import { ORDERING_LOCKED_MESSAGE } from '@/lib/limits'
import type { Settings } from '@/lib/validation'
import { banglaEnabled } from '@/lib/languages'

const IDLE_LOCK_CHOICES = [30, 60, 90, 120, 180] as const

export function SettingsForm({ initial, orderingLocked }: { initial: Settings; orderingLocked: boolean }) {
  const t = useT()
  const message = useMessage()
  const [state, formAction, pending] = useActionState<FormState, FormData>(updateSettings, {})
  const v = state.values
  const idleDefault =
    v?.autoLockIdleMinutes !== undefined
      ? v.autoLockIdleMinutes
      : initial.autoLockIdleMinutes === null
        ? 'off'
        : String(initial.autoLockIdleMinutes)
  const idleOptions =
    initial.autoLockIdleMinutes !== null && !(IDLE_LOCK_CHOICES as readonly number[]).includes(initial.autoLockIdleMinutes)
      ? [...IDLE_LOCK_CHOICES, initial.autoLockIdleMinutes].sort((a, b) => a - b)
      : [...IDLE_LOCK_CHOICES]
  return (
    <form key={formKey(state, initial)} action={formAction} aria-label={t.settings.formLabel} className="space-y-5">
      <Field label={t.settings.restaurantName} name="name" defaultValue={v?.name ?? initial.name} required />
      <div>
        <Field
          label={t.settings.defaultWait}
          name="defaultWaitMinutes"
          type="number"
          inputMode="numeric"
          defaultValue={v?.defaultWaitMinutes ?? initial.defaultWaitMinutes}
        />
        <p className="mt-1 text-sm text-muted">{t.settings.defaultWaitHint}</p>
      </div>
      {banglaEnabled() ? (
        <div>
          <Select
            label={t.settings.staffLanguage}
            name="staffLang"
            defaultValue={v?.staffLang ?? initial.staffLang}
            options={[
              { value: 'en', label: t.account.english },
              { value: 'bn', label: t.account.bangla },
            ]}
          />
          <p className="mt-1 text-sm text-muted">{t.settings.staffLanguageHint}</p>
        </div>
      ) : (
        // English only (languages.ts): the saved choice is kept as it is.
        <input type="hidden" name="staffLang" value={initial.staffLang} />
      )}
      <div>
        <Select
          label={t.settings.autoLockIdle}
          name="autoLockIdleMinutes"
          defaultValue={idleDefault}
          options={[
            { value: 'off', label: t.settings.autoLockOff },
            ...idleOptions.map((minutes) => ({
              value: String(minutes),
              label: t.settings.autoLockMinutes(minutes),
            })),
          ]}
        />
        <p className="mt-1 text-sm text-muted">{t.settings.autoLockIdleHint}</p>
      </div>
      <div className="space-y-1 rounded-lg border border-line bg-mist/50 p-3">
      <Checkbox
        label={t.settings.confirmFirstOrder}
        name="confirmFirstOrder"
        defaultChecked={v ? v.confirmFirstOrder === 'on' : initial.confirmFirstOrder}
      />
      {orderingLocked ? (
        <div>
          {/* Locked by Servdeck: submit "paused" unchanged so the rest of the form still saves. */}
          <input type="hidden" name="orderingPaused" value="on" />
          <p className="flex items-center gap-2.5 text-sm text-neutral-600">
            <input type="checkbox" checked disabled readOnly aria-hidden />
            <span>{t.settings.orderingIsPaused}</span>
          </p>
          <p className="mt-1 text-sm font-medium text-amber-800">{message(ORDERING_LOCKED_MESSAGE)}</p>
        </div>
      ) : (
        <Checkbox
          label={t.settings.pauseOrdering}
          name="orderingPaused"
          defaultChecked={v ? v.orderingPaused === 'on' : initial.orderingPaused}
        />
      )}
      </div>
      <FormMessage state={state} />
      <button disabled={pending} className="btn-action">{t.settings.save}</button>
    </form>
  )
}
