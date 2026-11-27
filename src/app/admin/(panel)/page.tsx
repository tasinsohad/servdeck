import type { Metadata } from 'next'
import Link from 'next/link'
import { requireAdmin } from '@/lib/admin/auth'
import { ATTENTION_CHIP, attentionText, averageOrder } from '@/lib/admin/format'
import { loadOverview } from '@/lib/admin/load'
import type { Totals } from '@/lib/admin/schemas'
import { formatTaka } from '@/lib/money'
import { SignupsChart } from './signups-chart'

export const metadata: Metadata = { title: 'Overview' }

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div role="group" aria-label={label} className="card p-5">
      <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums text-ink">{value}</p>
      {hint && <p className="mt-1 text-xs text-neutral-500">{hint}</p>}
    </div>
  )
}

function TotalsCard({ title, totals }: { title: string; totals: Totals }) {
  const items = [
    ['Orders', String(totals.orders)],
    ['Paid revenue (GMV)', formatTaka(totals.gmv)],
    ['Average paid order', formatTaka(averageOrder(totals.gmv, totals.paidOrders))],
    ['Help calls', String(totals.helpCalls)],
  ]
  return (
    <section aria-label={title} className="card p-4 sm:p-6">
      <h2 className="text-base font-semibold">{title}</h2>
      <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {items.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{label}</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-ink">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export default async function AdminOverviewPage() {
  await requireAdmin()
  const overview = await loadOverview()
  const r = overview.restaurants
  const ai = overview.aiImportsThisMonth
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Overview</h1>
          <p className="text-sm text-neutral-500">Every restaurant on Servdeck. Days start at midnight, Dhaka time.</p>
        </div>
        <Link href="/admin/restaurants" className="btn-secondary">All restaurants</Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Stat label="Restaurants" value={String(r.total)} />
        <Stat label="Active (ordered in 7 days)" value={String(r.active7d)} />
        <Stat label="New this week" value={String(r.newThisWeek)} />
        <Stat label="Suspended" value={String(r.suspended)} hint={r.closed > 0 ? `${r.closed} closed` : undefined} />
        <Stat
          label="AI menu imports this month"
          value={ai === null ? '—' : String(ai)}
          hint={ai === null ? 'Not available yet' : undefined}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <TotalsCard title="Today" totals={overview.today} />
        <TotalsCard title="Last 30 days" totals={overview.last30Days} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-label="Sign-ups, last 30 days" className="card p-4 sm:p-6">
          <h2 className="text-base font-semibold">Sign-ups, last 30 days</h2>
          <SignupsChart days={overview.signups} />
        </section>
        <section aria-label="Needs attention" className="card p-4 sm:p-6">
          <h2 className="text-base font-semibold">Needs attention</h2>
          {overview.attention.length === 0 ? (
            <p className="mt-3 text-sm text-neutral-500">Nothing needs attention right now.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {overview.attention.map((item) => (
                <li
                  key={`${item.restaurantId}-${item.reason}-${item.limit ?? ''}`}
                  className="flex items-start justify-between gap-3 py-3"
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
