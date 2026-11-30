import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/page-header'
import { parseId } from '@/lib/actions'
import { requireAdmin } from '@/lib/admin/auth'
import { formatDay } from '@/lib/admin/format'
import { loadRestaurantUsage } from '@/lib/admin/load'
import type { SearchParams } from '@/lib/admin/query'
import { parseStatsRange, STATS_PERIODS, STATS_PERIOD_LABEL } from '@/lib/admin/stats-range'
import { formatIsoDay } from '@/lib/admin/subscription-format'
import { RestaurantTabs } from '../restaurant-tabs'

export const metadata: Metadata = { title: 'Usage' }

export default async function RestaurantUsagePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<SearchParams>
}) {
  await requireAdmin()
  const [{ id }, query] = await Promise.all([params, searchParams])
  const restaurantId = parseId(id)
  if (!restaurantId) notFound()

  const range = parseStatsRange(query)
  const usage = await loadRestaurantUsage(restaurantId, range.from, range.to)
  if (!usage) notFound()

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin · Restaurants · Usage"
        title={usage.name}
        description={`${formatIsoDay(usage.from)} – ${formatIsoDay(usage.to)} (Asia/Dhaka)`}
        actions={
          <Link href="/admin/restaurants" className="btn-secondary">
            All restaurants
          </Link>
        }
      />
      <RestaurantTabs restaurantId={usage.restaurantId} active="usage" />

      <div className="card flex flex-wrap gap-2 p-4 shadow-sm">
        {STATS_PERIODS.filter((p) => p !== 'custom').map((p) => (
          <Link
            key={p}
            href={`/admin/restaurants/${usage.restaurantId}/usage?period=${p}`}
            className={range.period === p ? 'btn' : 'btn-secondary'}
          >
            {STATS_PERIOD_LABEL[p]}
          </Link>
        ))}
      </div>

      <section aria-label="Guest funnel and prints" className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <div className="card p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Guest QR visits</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{usage.funnel.scans}</p>
          <p className="mt-1 text-xs text-muted">
            {usage.funnel.menuViews} menu views · {usage.funnel.cartAdds} cart taps · {usage.funnel.orders} guest orders
          </p>
        </div>
        <div className="card p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Prints</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{usage.prints.total}</p>
          <p className="mt-1 text-xs text-muted">
            {usage.prints.bluetooth} Bluetooth · {usage.prints.browser} browser · {usage.prints.failed} failed
          </p>
        </div>
        <div className="card p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-neutral-600">App errors</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{usage.errors}</p>
        </div>
        <div className="card p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Slow screens (&gt;5s)</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{usage.slowScreens}</p>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card overflow-hidden shadow-sm">
          <div className="border-b border-line px-4 py-3">
            <h2 className="text-base font-semibold text-ink">Top screens</h2>
          </div>
          <table className="w-full text-sm">
            <thead className="bg-mist text-left text-xs uppercase text-neutral-600">
              <tr>
                <th scope="col" className="px-4 py-2.5">Screen</th>
                <th scope="col" className="px-4 py-2.5">Path</th>
                <th scope="col" className="px-4 py-2.5 text-right">Views</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {usage.topScreens.length === 0 ? (
                <tr><td colSpan={3} className="px-4 py-6 text-center text-muted">No page views yet.</td></tr>
              ) : (
                usage.topScreens.map((s) => (
                  <tr key={`${s.name}:${s.path}`}>
                    <td className="px-4 py-2.5 font-medium text-ink">{s.name}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-neutral-600">{s.path}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{s.visits}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>

        <section className="card overflow-hidden shadow-sm">
          <div className="border-b border-line px-4 py-3">
            <h2 className="text-base font-semibold text-ink">Top button taps</h2>
          </div>
          <table className="w-full text-sm">
            <thead className="bg-mist text-left text-xs uppercase text-neutral-600">
              <tr>
                <th scope="col" className="px-4 py-2.5">Control</th>
                <th scope="col" className="px-4 py-2.5 text-right">Taps</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {usage.topTaps.length === 0 ? (
                <tr><td colSpan={2} className="px-4 py-6 text-center text-muted">No button taps yet.</td></tr>
              ) : (
                usage.topTaps.map((tap) => (
                  <tr key={tap.name}>
                    <td className="px-4 py-2.5 font-medium text-ink">{tap.name}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{tap.taps}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>
      </div>

      <section className="card overflow-hidden shadow-sm">
        <div className="border-b border-line px-4 py-3">
          <h2 className="text-base font-semibold text-ink">Daily usage</h2>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-mist text-left text-xs uppercase text-neutral-600">
            <tr>
              <th scope="col" className="px-4 py-2.5">Day</th>
              <th scope="col" className="px-4 py-2.5 text-right">Page views</th>
              <th scope="col" className="px-4 py-2.5 text-right">Taps</th>
              <th scope="col" className="px-4 py-2.5 text-right">Prints</th>
              <th scope="col" className="px-4 py-2.5 text-right">Errors</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {usage.daily.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-muted">No daily events yet.</td></tr>
            ) : (
              usage.daily.map((d) => (
                <tr key={d.day}>
                  <td className="px-4 py-2.5 font-medium text-ink">{formatDay(d.day)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{d.pageViews}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{d.taps}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{d.prints}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{d.errors}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  )
}
