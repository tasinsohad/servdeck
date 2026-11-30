'use client'

import { useActionState, useState } from 'react'
import { Field, Select } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { PLAN_LABEL } from '@/lib/admin/format'
import { formatIsoDay, PAYMENT_METHOD_LABEL, SUBSCRIPTION_KIND_LABEL } from '@/lib/admin/subscription-format'
import type { PlanPreset } from '@/lib/admin/subscription-schemas'
import { formKey } from '@/lib/forms'
import { takaAmount } from '@/lib/money'
import {
  ASSIGNABLE_PLANS,
  assignDefaults,
  ASSIGN_KINDS,
  PLAN_LENGTHS,
  SUBSCRIPTION_PAYMENT_METHODS,
  type AssignablePlan,
  type AssignKind,
} from '@/lib/subscription/plans'
import { addDays, periodEnd } from '@/lib/subscription/state'
import type { AdminFormState } from '../../../admin-action-form'
import { assignPlanAction } from './actions'

function defaultPriceText(presets: PlanPreset[], plan: AssignablePlan, months: number) {
  const defaults = assignDefaults(presets, plan, months)
  return {
    monthly: defaults.monthlyPrice !== null ? takaAmount(defaults.monthlyPrice) : '',
    payment: defaults.paymentAmount !== null ? takaAmount(defaults.paymentAmount) : '',
  }
}

export function AssignPlanForm({
  restaurantId,
  today,
  latestEndsOn,
  presets,
}: {
  restaurantId: string
  today: string
  latestEndsOn: string | null
  presets: PlanPreset[]
}) {
  const canStartAfter = latestEndsOn !== null && latestEndsOn >= today
  const afterStartsOn = canStartAfter ? addDays(latestEndsOn, 1) : today

  const [state, action, pending] = useActionState<AdminFormState, FormData>(
    assignPlanAction.bind(null, restaurantId),
    {},
  )

  const initial = defaultPriceText(presets, 'standard', 1)
  const [plan, setPlan] = useState<AssignablePlan>('standard')
  const [kind, setKind] = useState<AssignKind>('paid')
  const [startMode, setStartMode] = useState<'today' | 'after'>('today')
  const [lengthMode, setLengthMode] = useState<'months' | 'custom'>('months')
  const [months, setMonths] = useState<number>(1)
  const [monthlyPrice, setMonthlyPrice] = useState<string>(initial.monthly)
  const [paymentAmount, setPaymentAmount] = useState<string>(initial.payment)
  const [recordPayment, setRecordPayment] = useState<boolean>(true)
  const [customEndsOn, setCustomEndsOn] = useState<string>(periodEnd(today, 1))

  function onPlanOrMonthsChange(nextPlan: AssignablePlan, nextMonths: number) {
    const next = defaultPriceText(presets, nextPlan, nextMonths)
    setMonthlyPrice(next.monthly)
    setPaymentAmount(next.payment)
  }

  const effectiveStart = startMode === 'after' ? afterStartsOn : today
  const estimatedEnd = lengthMode === 'months' ? periodEnd(effectiveStart, months) : customEndsOn

  return (
    <form key={formKey(state)} action={action} aria-label="Assign plan" className="space-y-4">
      <input type="hidden" name="todayStartsOn" value={today} />
      <input type="hidden" name="afterStartsOn" value={afterStartsOn} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Select
          label="Plan"
          name="plan"
          value={plan}
          onChange={(e) => {
            const nextPlan = e.currentTarget.value as AssignablePlan
            setPlan(nextPlan)
            onPlanOrMonthsChange(nextPlan, months)
          }}
          options={ASSIGNABLE_PLANS.map((p) => ({ value: p, label: PLAN_LABEL[p] }))}
        />
        <Select
          label="Kind"
          name="kind"
          value={kind}
          onChange={(e) => setKind(e.currentTarget.value as AssignKind)}
          options={ASSIGN_KINDS.map((k) => ({ value: k, label: SUBSCRIPTION_KIND_LABEL[k] }))}
        />
        <Select
          label="Start"
          name="startMode"
          value={startMode}
          onChange={(e) => setStartMode(e.currentTarget.value as 'today' | 'after')}
          options={[
            { value: 'today', label: `Start today (${formatIsoDay(today)})` },
            ...(canStartAfter
              ? [{ value: 'after', label: `After current period (${formatIsoDay(afterStartsOn)})` }]
              : []),
          ]}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Select
          label="Length type"
          name="lengthMode"
          value={lengthMode}
          onChange={(e) => setLengthMode(e.currentTarget.value as 'months' | 'custom')}
          options={[
            { value: 'months', label: 'Standard months' },
            { value: 'custom', label: 'Custom end date' },
          ]}
        />
        {lengthMode === 'months' ? (
          <Select
            label="Length"
            name="months"
            value={String(months)}
            onChange={(e) => {
              const nextMonths = Number(e.currentTarget.value)
              setMonths(nextMonths)
              onPlanOrMonthsChange(plan, nextMonths)
            }}
            options={PLAN_LENGTHS.map((m) => ({ value: String(m), label: `${m} month${m === 1 ? '' : 's'}` }))}
          />
        ) : (
          <Field
            label="Ends on"
            name="endsOn"
            type="date"
            min={effectiveStart}
            value={customEndsOn}
            onChange={(e) => setCustomEndsOn(e.currentTarget.value)}
            required
          />
        )}
        {kind === 'paid' && (
          <Field
            label="Monthly price (৳)"
            name="monthlyPrice"
            value={monthlyPrice}
            onChange={(e) => setMonthlyPrice(e.currentTarget.value)}
            required
          />
        )}
      </div>

      <p className="text-xs text-neutral-600">
        Runs {formatIsoDay(effectiveStart)} – {formatIsoDay(estimatedEnd)} and applies the {PLAN_LABEL[plan]} limits immediately.
      </p>

      <Field label="Note (optional)" name="note" maxLength={500} defaultValue={state.values?.note ?? ''} />

      {kind === 'paid' && (
        <div className="space-y-3 rounded-lg border border-line bg-mist/40 p-3">
          <label className="flex min-h-9 items-center gap-2.5 text-sm text-ink">
            <input
              type="checkbox"
              name="recordPayment"
              checked={recordPayment}
              onChange={(e) => setRecordPayment(e.currentTarget.checked)}
            />
            <span>Record payment now</span>
          </label>
          {recordPayment && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field
                label="Payment amount (৳)"
                name="paymentAmount"
                value={paymentAmount}
                onChange={(e) => setPaymentAmount(e.currentTarget.value)}
                required
              />
              <Select
                label="Method"
                name="paymentMethod"
                defaultValue="bkash"
                options={SUBSCRIPTION_PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABEL[m] }))}
              />
              <Field label="Reference (optional)" name="paymentReference" maxLength={60} placeholder="TRX..." />
              <Field label="Paid on" name="paymentPaidOn" type="date" max={today} defaultValue={today} />
            </div>
          )}
        </div>
      )}

      <FormMessage state={state} />
      <button disabled={pending} className="btn">
        Assign plan
      </button>
    </form>
  )
}
