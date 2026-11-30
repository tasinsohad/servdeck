import Link from 'next/link'
import { PageHeader } from '@/components/page-header'
import { requireStaff } from '@/lib/auth/staff'
import { staffText } from '@/lib/i18n/staff'
import { formatTaka } from '@/lib/money'
import { formatSubscriptionDay, mySubscriptionSchema } from '@/lib/subscription/schemas'
import { createClient } from '@/lib/supabase/server'

export default async function StaffSubscriptionPage() {
  const staff = await requireStaff(['manager'])
  const t = staffText(staff.lang)
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_my_subscription', {
    p_restaurant_id: staff.restaurantId,
  })
  if (error) throw error
  const sub = mySubscriptionSchema.parse(data)

  const phaseStyle =
    sub.phase === 'paused' || sub.phase === 'grace'
      ? 'bg-red-50 text-red-700'
      : sub.phase === 'ending_soon'
        ? 'bg-amber-50 text-amber-800'
        : sub.phase === 'active'
          ? 'bg-brand-tint text-brand-strong'
          : 'bg-mist text-neutral-600'

  const hasContact = Boolean(sub.contact.phone || sub.contact.whatsapp || sub.contact.bkash)

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader
        eyebrow={t.subscription.eyebrow}
        title={t.subscription.title}
        description={t.subscription.description}
        actions={
          <Link href="/app/settings" className="btn-secondary">
            {t.subscription.backToSettings}
          </Link>
        }
      />

      <section aria-label={t.subscription.currentPlan} className="card p-4 sm:p-6">
        <dl className="grid gap-4 sm:grid-cols-3">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wider text-neutral-600">
              {t.subscription.currentPlan}
            </dt>
            <dd className="mt-1 text-lg font-semibold text-ink">{t.subscription.plans[sub.plan]}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wider text-neutral-600">
              {t.subscription.state}
            </dt>
            <dd className="mt-1">
              <span className={`chip ${phaseStyle}`}>{t.subscription.phases[sub.phase]}</span>
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wider text-neutral-600">
              {t.subscription.endsOn}
            </dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-ink">
              {sub.endsOn ? formatSubscriptionDay(staff.lang, sub.endsOn) : t.subscription.noPeriod}
            </dd>
          </div>
        </dl>
        <p className="mt-4 text-xs text-neutral-600">{t.subscription.readOnlyNote}</p>
      </section>

      <section aria-label={t.subscription.renewTitle} className="card p-4 sm:p-6">
        <h2 className="text-base font-semibold text-ink">{t.subscription.renewTitle}</h2>
        <p className="mt-0.5 text-sm text-muted">{t.subscription.renewHint}</p>
        {hasContact ? (
          <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-3">
            {sub.contact.phone && (
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-neutral-600">
                  {t.subscription.phone}
                </dt>
                <dd className="mt-1 font-medium tabular-nums text-ink">{sub.contact.phone}</dd>
              </div>
            )}
            {sub.contact.whatsapp && (
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-neutral-600">
                  {t.subscription.whatsapp}
                </dt>
                <dd className="mt-1 font-medium tabular-nums text-ink">{sub.contact.whatsapp}</dd>
              </div>
            )}
            {sub.contact.bkash && (
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-neutral-600">
                  {t.subscription.bkash}
                </dt>
                <dd className="mt-1 font-medium tabular-nums text-ink">{sub.contact.bkash}</dd>
              </div>
            )}
          </dl>
        ) : (
          <p className="mt-3 text-sm text-neutral-600">{t.subscription.noContact}</p>
        )}
      </section>

      <section aria-label={t.subscription.periodsTitle} className="card overflow-hidden">
        <div className="border-b border-line px-4 py-4 sm:px-6">
          <h2 className="text-base font-semibold text-ink">{t.subscription.periodsTitle}</h2>
        </div>
        {sub.periods.length === 0 ? (
          <p className="p-4 text-sm text-muted sm:p-6">{t.subscription.noPeriods}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-mist text-xs font-semibold uppercase tracking-wide text-neutral-600">
                <tr>
                  <th className="px-4 py-3">{t.subscription.colPeriod}</th>
                  <th className="px-4 py-3">{t.subscription.colPlan}</th>
                  <th className="px-4 py-3">{t.subscription.colKind}</th>
                  <th className="px-4 py-3 text-right">{t.subscription.colMonthly}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {sub.periods.map((period) => (
                  <tr key={period.id}>
                    <td className="px-4 py-3 tabular-nums">
                      {formatSubscriptionDay(staff.lang, period.startsOn)} – {formatSubscriptionDay(staff.lang, period.endsOn)}
                    </td>
                    <td className="px-4 py-3 font-medium">{t.subscription.plans[period.plan]}</td>
                    <td className="px-4 py-3">{t.subscription.kinds[period.kind]}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {period.monthlyPrice !== null ? formatTaka(period.monthlyPrice) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-label={t.subscription.paymentsTitle} className="card overflow-hidden">
        <div className="border-b border-line px-4 py-4 sm:px-6">
          <h2 className="text-base font-semibold text-ink">{t.subscription.paymentsTitle}</h2>
        </div>
        {sub.payments.length === 0 ? (
          <p className="p-4 text-sm text-muted sm:p-6">{t.subscription.noPayments}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-mist text-xs font-semibold uppercase tracking-wide text-neutral-600">
                <tr>
                  <th className="px-4 py-3">{t.subscription.colDate}</th>
                  <th className="px-4 py-3">{t.subscription.colMethod}</th>
                  <th className="px-4 py-3">{t.subscription.colReference}</th>
                  <th className="px-4 py-3 text-right">{t.subscription.colAmount}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {sub.payments.map((payment) => (
                  <tr key={payment.id}>
                    <td className="px-4 py-3 tabular-nums">{formatSubscriptionDay(staff.lang, payment.paidOn)}</td>
                    <td className="px-4 py-3">{t.subscription.methods[payment.method]}</td>
                    <td className="px-4 py-3 font-mono text-xs">{payment.reference ?? '—'}</td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums">{formatTaka(payment.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
