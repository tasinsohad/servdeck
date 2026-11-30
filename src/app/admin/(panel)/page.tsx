import type { Metadata } from 'next'
import Link from 'next/link'
import { requireAdmin } from '@/lib/admin/auth'
import { ATTENTION_CHIP, attentionText, averageOrder } from '@/lib/admin/format'
import { loadOverview, loadPlatformSettings } from '@/lib/admin/load'
import { formatIsoDay, PHASE_CHIP_CLASS } from '@/lib/admin/subscription-format'
import type { Totals } from '@/lib/admin/schemas'
import { formatTaka } from '@/lib/money'
import { BanIcon, CheckIcon, ListIcon, PlusIcon, ReceiptIcon, StoreIcon } from '@/components/icons'
import { EmptyState, PageHeader } from '@/components/page-header'
import { SignupsChart } from './signups-chart'

export const metadata: Metadata = { title: 'Overview' }

const TONE = {
  brand: 'bg-brand-tint text-brand',
  blue: 'bg-blue-50 text-blue-700',
  amber: 'bg-amber-50 text-amber-700',
  slate: 'bg-mist text-neutral-600',
} as const

function Stat({
  label,
  value,
  hint,
  icon,
  tone = 'brand',
}: {
  label: string
  value: string
  hint?: string
  icon: React.ReactNode
  tone?: keyof typeof TONE
}) {
  return (
    <div role="group" aria-label={label} className="card flex flex-col justify-between p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-neutral-600">{label}</p>
        <span aria-hidden className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${TONE[tone]}`}>
          {icon}
        </span>
      </div>
      <div>
        <p className="text-3xl font-bold tabular-nums text-ink">{value}</p>
        {hint && <p className="mt-1 text-xs font-medium text-neutral-600">{hint}</p>}
      </div>
    </div>
  )
}

function TotalsCard({ title, totals }: { title: string; totals: Totals }) {
  const items = [
    ['Orders', String(totals.orders)],
    ['Paid revenue (GMV)', formatTaka(totals.gmv)],
    ['Average bill', formatTaka(averageOrder(totals.gmv, totals.bills))],
    ['Help calls', String(totals.helpCalls)],
  ]
  return (
    <section aria-label={title} className="card shadow-sm">
      <div className="border-b border-line px-4 py-4 sm:px-6">
        <h2 className="text-base font-semibold text-ink">{title}</h2>
      </div>
      <dl className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-4 sm:p-6">
        {items.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs font-semibold uppercase tracking-wider text-neutral-600">{label}</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums text-ink">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export default async function AdminOverviewPage() {
  await requireAdmin()
  const [overview, settings] = await Promise.all([loadOverview(), loadPlatformSettings()])
  const r = overview.restaurants
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin · Overview"
        title="Overview"
        description="Every restaurant on Servdeck. Days start at midnight, Dhaka time."
        actions={<Link href="/admin/restaurants" className="btn-secondary">All restaurants</Link>}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Stat label="Restaurants" value={String(r.total)} icon={<StoreIcon className="h-[18px] w-[18px]" />} />
        <Stat label="Active (ordered in 7 days)" value={String(r.active7d)} icon={<ReceiptIcon className="h-[18px] w-[18px]" />} />
        <Stat label="New this week" value={String(r.newThisWeek)} tone="blue" icon={<PlusIcon className="h-[18px] w-[18px]" />} />
        <Stat
          label="Suspended"
          value={String(r.suspended)}
          hint={r.closed > 0 ? `${r.closed} closed` : undefined}
          tone="amber"
          icon={<BanIcon className="h-[18px] w-[18px]" />}
        />
        <Stat
          label="AI menu imports this month"
          value={String(overview.aiImportsThisMonth)}
          hint={settings.ai.enabled ? undefined : 'AI menu import is off'}
          tone="slate"
          icon={<ListIcon className="h-[18px] w-[18px]" />}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <TotalsCard title="Today" totals={overview.today} />
        <TotalsCard title="Last 30 days" totals={overview.last30Days} />
      </div>

      <section aria-label="Subscriptions" className="card shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-4 sm:px-6">
          <h2 className="text-base font-semibold text-ink">Subscriptions</h2>
          <Link href="/admin/settings/plans" className="text-sm font-medium text-brand hover:underline">
            Plans & prices
          </Link>
        </div>
        <div className="space-y-5 p-4 sm:p-6">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Monthly recurring (MRR)</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums text-ink">{formatTaka(overview.subscriptions.mrr)}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Collected this month</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums text-ink">
                {formatTaka(overview.subscriptions.collectedThisMonth)}
              </dd>
              <dd className="text-xs tabular-nums text-neutral-600">
                Last month {formatTaka(overview.subscriptions.collectedLastMonth)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-neutral-600">On trial / Active</dt>
              <dd className="mt-1 flex flex-wrap gap-2 text-sm">
                <Link href="/admin/restaurants?subscription=trial" className="chip bg-mist text-ink hover:underline">
                  {overview.subscriptions.byPhase.trial} Trial
                </Link>
                <Link href="/admin/restaurants?subscription=paid" className="chip bg-brand-tint text-brand-strong hover:underline">
                  {overview.subscriptions.byPhase.active} Active
                </Link>
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Renewals</dt>
              <dd className="mt-1 flex flex-wrap gap-2 text-sm">
                <Link href="/admin/restaurants?subscription=ending" className="chip bg-amber-50 text-amber-800 hover:underline">
                  {overview.subscriptions.byPhase.endingSoon} Ending soon
                </Link>
                <Link href="/admin/restaurants?subscription=grace" className="chip bg-red-50 text-red-700 hover:underline">
                  {overview.subscriptions.byPhase.grace} Grace
                </Link>
                <Link href="/admin/restaurants?subscription=paused" className="chip bg-red-100 text-red-800 hover:underline">
                  {overview.subscriptions.byPhase.paused} Paused
                </Link>
              </dd>
            </div>
          </dl>

          {(overview.subscriptions.trialsEndingThisWeek.length > 0 || overview.subscriptions.needsRenewal.length > 0) && (
            <div className="grid gap-4 border-t border-line pt-4 md:grid-cols-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Trials ending this week</h3>
                {overview.subscriptions.trialsEndingThisWeek.length === 0 ? (
                  <p className="mt-2 text-sm text-muted">None ending this week.</p>
                ) : (
                  <ul className="mt-2 divide-y divide-line text-sm">
                    {overview.subscriptions.trialsEndingThisWeek.map((item) => (
                      <li key={item.restaurantId} className="flex items-center justify-between py-1.5">
                        <Link href={`/admin/restaurants/${item.restaurantId}/subscription`} className="font-medium text-ink hover:underline">
                          {item.name}
                        </Link>
                        <span className="text-xs tabular-nums text-neutral-600">Ends {formatIsoDay(item.endsOn)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Needs renewal (grace / paused)</h3>
                {overview.subscriptions.needsRenewal.length === 0 ? (
                  <p className="mt-2 text-sm text-muted">No overdue subscriptions.</p>
                ) : (
                  <ul className="mt-2 divide-y divide-line text-sm">
                    {overview.subscriptions.needsRenewal.map((item) => (
                      <li key={item.restaurantId} className="flex items-center justify-between py-1.5">
                        <Link href={`/admin/restaurants/${item.restaurantId}/subscription`} className="font-medium text-ink hover:underline">
                          {item.name}
                        </Link>
                        <span className={`chip ${PHASE_CHIP_CLASS[item.phase]}`}>
                          Ended {formatIsoDay(item.endsOn)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-label="Sign-ups, last 30 days" className="card shadow-sm">
          <div className="border-b border-line px-4 py-4 sm:px-6">
            <h2 className="text-base font-semibold text-ink">Sign-ups, last 30 days</h2>
          </div>
          <div className="px-4 pb-4 sm:px-6 sm:pb-6">
            <SignupsChart days={overview.signups} />
          </div>
        </section>
        <section aria-label="Needs attention" className="card shadow-sm">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-6">
            <h2 className="text-base font-semibold text-ink">Needs attention</h2>
            {overview.attention.length > 0 && (
              <span className="chip border border-red-200 bg-red-50 tabular-nums text-red-700">{overview.attention.length}</span>
            )}
          </div>
          {overview.attention.length === 0 ? (
            <EmptyState icon={<CheckIcon className="h-5 w-5" />}>Nothing needs attention right now.</EmptyState>
          ) : (
            <ul className="divide-y divide-line px-4 sm:px-6">
              {overview.attention.map((item) => (
                <li
                  key={`${item.restaurantId}-${item.reason}-${item.limit ?? ''}`}
                  className="flex items-start justify-between gap-3 py-3.5"
                >
                  <div className="min-w-0">
                    <Link href={`/admin/restaurants/${item.restaurantId}`} className="font-medium text-ink hover:underline">
                      {item.name}
                    </Link>
                    <p className="text-sm text-neutral-500">{attentionText(item)}</p>
                  </div>
                  <span
                    className={`chip ${item.reason === 'unanswered_calls' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}
                  >
                    {ATTENTION_CHIP[item.reason]}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
