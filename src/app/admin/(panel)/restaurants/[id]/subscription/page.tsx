import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Field, Select } from '@/components/field'
import { AlertIcon } from '@/components/icons'
import { PageHeader } from '@/components/page-header'
import { parseId } from '@/lib/actions'
import { requireAdmin } from '@/lib/admin/auth'
import { PLAN_LABEL, STATUS_LABEL } from '@/lib/admin/format'
import { loadAdminPlans, loadRestaurantSubscription } from '@/lib/admin/load'
import { can } from '@/lib/admin/permissions'
import {
  formatIsoDay,
  PAYMENT_METHOD_LABEL,
  periodRangeText,
  PHASE_CHIP_CLASS,
  SUBSCRIPTION_KIND_LABEL,
  subscriptionPhaseBadge,
  subscriptionSummaryText,
} from '@/lib/admin/subscription-format'
import { formatTaka, takaAmount } from '@/lib/money'
import { SUBSCRIPTION_PAYMENT_METHODS } from '@/lib/subscription/plans'
import { AdminActionForm } from '../../../admin-action-form'
import { PlanChip, StatusChip } from '../../../chips'
import { RestaurantTabs } from '../restaurant-tabs'
import {
  correctSubscriptionPaymentAction,
  endSubscriptionAction,
  extendSubscriptionAction,
  recordSubscriptionPaymentAction,
  startTrialAction,
} from './actions'
import { AssignPlanForm } from './assign-plan-form'

export const metadata: Metadata = { title: 'Subscription' }

const CARD = 'card p-4 shadow-sm sm:p-6'
const H2 = 'text-base font-semibold text-ink'

export default async function RestaurantSubscriptionPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin()
  const { id } = await params
  const restaurantId = parseId(id)
  if (!restaurantId) notFound()

  const [sub, plans] = await Promise.all([loadRestaurantSubscription(restaurantId), loadAdminPlans()])
  if (!sub) notFound()

  const owner = can(admin.role, 'manage_subscription')
  const latestEndsOn = sub.periods[0]?.endsOn ?? sub.endsOn
  const canEndNow = sub.periods.some((p) => p.startsOn <= sub.today && p.endsOn >= sub.today)

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin · Restaurants"
        title={sub.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusChip status={sub.status} />
            <PlanChip plan={sub.plan} />
            <span className={`chip ${PHASE_CHIP_CLASS[sub.phase]}`}>
              {subscriptionPhaseBadge(sub.phase, sub.kind)}
            </span>
            <span>{subscriptionSummaryText(sub.phase, sub.kind, sub.endsOn, sub.today)}</span>
          </span>
        }
        actions={
          <>
            <Link href="/admin/restaurants" className="btn-secondary">
              All restaurants
            </Link>
            <Link href={`/admin/audit?restaurant=${sub.restaurantId}`} className="btn-secondary">
              Audit log
            </Link>
          </>
        }
      />

      <RestaurantTabs restaurantId={sub.restaurantId} active="subscription" />

      {sub.status !== 'active' && (
        <p role="note" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Account is {STATUS_LABEL[sub.status].toLowerCase()}. That blocks ordering separately from the subscription state.
          </span>
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-6">
          <section aria-label="Current plan and limits" className={CARD}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className={H2}>Current state</h2>
              <span data-testid="subscription-phase" className={`chip ${PHASE_CHIP_CLASS[sub.phase]}`}>
                {subscriptionPhaseBadge(sub.phase, sub.kind)}
              </span>
            </div>
            <p className="mt-2 text-sm text-neutral-700">
              {subscriptionSummaryText(sub.phase, sub.kind, sub.endsOn, sub.today)}
            </p>
            <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-3 lg:grid-cols-6">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Plan</dt>
                <dd className="mt-0.5 font-medium text-ink">{PLAN_LABEL[sub.plan]}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Tables</dt>
                <dd className="mt-0.5 font-medium tabular-nums text-ink">{sub.limits.maxTables}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Staff</dt>
                <dd className="mt-0.5 font-medium tabular-nums text-ink">{sub.limits.maxStaff}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Dishes</dt>
                <dd className="mt-0.5 font-medium tabular-nums text-ink">{sub.limits.maxDishes}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Storage</dt>
                <dd className="mt-0.5 font-medium tabular-nums text-ink">{sub.limits.storageMb} MB</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-neutral-600">QR branding</dt>
                <dd className="mt-0.5 font-medium text-ink">{sub.qrBrandingRemovable ? 'Removable' : 'Servdeck branded'}</dd>
              </div>
            </dl>
          </section>

          <section aria-label="Periods" className={`${CARD} overflow-hidden p-0 sm:p-0`}>
            <div className="border-b border-line px-4 py-4 sm:px-6">
              <h2 className={H2}>Subscription periods</h2>
            </div>
            {sub.periods.length === 0 ? (
              <p className="p-4 text-sm text-muted sm:p-6">No subscription periods yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] text-sm">
                  <thead className="bg-mist text-left text-xs font-semibold uppercase tracking-wide text-neutral-600">
                    <tr>
                      <th scope="col" className="px-4 py-3">Period</th>
                      <th scope="col" className="px-4 py-3">Plan</th>
                      <th scope="col" className="px-4 py-3">Kind</th>
                      <th scope="col" className="px-4 py-3 text-right">Monthly</th>
                      <th scope="col" className="px-4 py-3 text-right">Paid</th>
                      <th scope="col" className="px-4 py-3">Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {sub.periods.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-3 font-medium tabular-nums text-ink">
                          {periodRangeText(p.startsOn, p.endsOn)}
                        </td>
                        <td className="px-4 py-3">{PLAN_LABEL[p.plan]}</td>
                        <td className="px-4 py-3">{SUBSCRIPTION_KIND_LABEL[p.kind]}</td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {p.monthlyPrice !== null ? formatTaka(p.monthlyPrice) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-medium tabular-nums">
                          {formatTaka(p.paid)}
                        </td>
                        <td className="px-4 py-3 text-neutral-600">{p.note ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-label="Payments" className={`${CARD} space-y-4`}>
            <h2 className={H2}>Payments</h2>
            {sub.payments.length === 0 ? (
              <p className="text-sm text-muted">No subscription payments recorded yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {sub.payments.map((payment) => (
                  <li key={payment.id} className="space-y-2 py-3 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <span className="font-semibold tabular-nums text-ink">{formatTaka(payment.amount)}</span>
                        <span className="text-neutral-600"> · {PAYMENT_METHOD_LABEL[payment.method]}</span>
                        {payment.reference && <span className="font-mono text-xs text-neutral-600"> · {payment.reference}</span>}
                      </div>
                      <span className="text-xs tabular-nums text-neutral-600">
                        Paid {formatIsoDay(payment.paidOn)}
                        {payment.recordedBy ? ` · ${payment.recordedBy}` : ''}
                      </span>
                    </div>
                    {payment.note && <p className="text-xs text-neutral-600">{payment.note}</p>}
                    {owner && (
                      <details className="rounded-md border border-line bg-mist/40 px-3 py-2">
                        <summary className="cursor-pointer text-xs font-medium text-neutral-700">Correct payment</summary>
                        <div className="mt-3">
                          <AdminActionForm
                            label="Save payment correction"
                            tone="secondary"
                            action={correctSubscriptionPaymentAction.bind(null, sub.restaurantId, payment.id)}
                          >
                            <div className="grid gap-3 sm:grid-cols-3">
                              <Field label="Amount (৳)" name="amount" defaultValue={takaAmount(payment.amount)} required />
                              <Select
                                label="Method"
                                name="method"
                                defaultValue={payment.method}
                                options={SUBSCRIPTION_PAYMENT_METHODS.map((m) => ({
                                  value: m,
                                  label: PAYMENT_METHOD_LABEL[m],
                                }))}
                              />
                              <Field label="Reference (optional)" name="reference" defaultValue={payment.reference ?? ''} maxLength={60} />
                            </div>
                          </AdminActionForm>
                        </div>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside aria-label="Subscription controls" className="space-y-6">
          {!owner ? (
            <section aria-label="Subscription controls" className={CARD}>
              <h2 className={H2}>Subscription controls</h2>
              <p className="mt-2 text-sm text-muted">
                Only owner admins can start trials, assign plans, extend periods or record payments.
              </p>
            </section>
          ) : (
            <>
              <section aria-label="Assign plan" className={`${CARD} space-y-4`}>
                <h2 className={H2}>Assign plan</h2>
                <AssignPlanForm
                  restaurantId={sub.restaurantId}
                  today={sub.today}
                  latestEndsOn={latestEndsOn}
                  presets={plans.presets}
                />
              </section>

              <section aria-label="Start trial" className={`${CARD} space-y-4`}>
                <h2 className={H2}>Start trial</h2>
                <AdminActionForm
                  label="Start trial"
                  tone="secondary"
                  reason={false}
                  action={startTrialAction.bind(null, sub.restaurantId)}
                >
                  <Field
                    label="Trial days"
                    name="days"
                    type="number"
                    min={1}
                    max={90}
                    defaultValue={plans.trialDays}
                    required
                  />
                  <Field label="Note (optional)" name="note" maxLength={500} />
                </AdminActionForm>
              </section>

              <section aria-label="Extend subscription" className={`${CARD} space-y-4`}>
                <h2 className={H2}>Extend current period</h2>
                {sub.periods.length === 0 ? (
                  <p className="text-sm text-muted">Assign a plan or start a trial before extending.</p>
                ) : (
                  <AdminActionForm
                    label="Extend subscription"
                    tone="secondary"
                    action={extendSubscriptionAction.bind(null, sub.restaurantId)}
                  >
                    <input type="hidden" name="mode" value="days" />
                    <Field
                      label="Extra days"
                      name="days"
                      type="number"
                      min={1}
                      max={366}
                      defaultValue={15}
                      required
                    />
                  </AdminActionForm>
                )}
              </section>

              {sub.periods.length > 0 && (
                <section aria-label="Record payment" className={`${CARD} space-y-4`}>
                  <h2 className={H2}>Record payment</h2>
                  <AdminActionForm
                    label="Record payment"
                    tone="secondary"
                    reason={false}
                    action={recordSubscriptionPaymentAction.bind(null, sub.restaurantId)}
                  >
                    <Select
                      label="Period"
                      name="periodId"
                      defaultValue={sub.periods[0]?.id}
                      options={sub.periods.map((p) => ({
                        value: p.id,
                        label: `${PLAN_LABEL[p.plan]} (${formatIsoDay(p.startsOn)} – ${formatIsoDay(p.endsOn)})`,
                      }))}
                    />
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Amount (৳)" name="amount" required />
                      <Select
                        label="Method"
                        name="method"
                        defaultValue="bkash"
                        options={SUBSCRIPTION_PAYMENT_METHODS.map((m) => ({
                          value: m,
                          label: PAYMENT_METHOD_LABEL[m],
                        }))}
                      />
                    </div>
                    <Field label="Reference (optional)" name="reference" maxLength={60} />
                    <Field label="Paid on" name="paidOn" type="date" max={sub.today} defaultValue={sub.today} />
                    <Field label="Note (optional)" name="note" maxLength={500} />
                  </AdminActionForm>
                </section>
              )}

              {canEndNow && (
                <section aria-label="End now" className={`${CARD} space-y-4 border-red-200`}>
                  <h2 className={H2}>End today</h2>
                  <AdminActionForm
                    label="End subscription today"
                    tone="danger"
                    action={endSubscriptionAction.bind(null, sub.restaurantId)}
                    confirm={`End ${sub.name}'s current period today (${formatIsoDay(sub.today)})?`}
                    description="Moves the current period's end date to today. Grace and pause rules will apply afterwards."
                  />
                </section>
              )}
            </>
          )}
        </aside>
      </div>
    </div>
  )
}
