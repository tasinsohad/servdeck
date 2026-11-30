import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Field } from '@/components/field'
import { PageHeader } from '@/components/page-header'
import { parseId } from '@/lib/actions'
import { requireAdmin } from '@/lib/admin/auth'
import { formatDay } from '@/lib/admin/format'
import { loadRestaurantStats } from '@/lib/admin/load'
import type { SearchParams } from '@/lib/admin/query'
import { parseStatsRange, STATS_PERIODS, STATS_PERIOD_LABEL } from '@/lib/admin/stats-range'
import { formatIsoDay, formatYearMonth, PAYMENT_METHOD_LABEL } from '@/lib/admin/subscription-format'
import { formatTaka } from '@/lib/money'
import { RestaurantTabs } from '../restaurant-tabs'
import { AppUseSection } from './app-use-section'
import { DailyRevenueChart } from './daily-chart'

export const metadata: Metadata = { title: 'Stats' }

const CARD = 'card p-4 shadow-sm sm:p-6'
const H2 = 'text-base font-semibold text-ink'

function methodLabel(method: string): string {
  return Object.hasOwn(PAYMENT_METHOD_LABEL, method)
    ? PAYMENT_METHOD_LABEL[method as keyof typeof PAYMENT_METHOD_LABEL]
    : method
}

export default async function RestaurantStatsPage({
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
  const stats = await loadRestaurantStats(restaurantId, range.from, range.to)
  if (!stats) notFound()

  const { sales } = stats

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin · Restaurants · Stats"
        title={stats.name}
        description={`${formatIsoDay(stats.from)} – ${formatIsoDay(stats.to)} (Asia/Dhaka)`}
        actions={
          <>
            <Link href="/admin/restaurants" className="btn-secondary">
              All restaurants
            </Link>
            <Link href="/admin/restaurants/compare" className="btn-secondary">
              Compare all
            </Link>
          </>
        }
      />

      <RestaurantTabs restaurantId={stats.restaurantId} active="stats" />

      <section aria-label="Period" className="card p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap gap-2">
            {STATS_PERIODS.filter((p) => p !== 'custom').map((p) => {
              const active = range.period === p
              return (
                <Link
                  key={p}
                  href={`/admin/restaurants/${stats.restaurantId}/stats?period=${p}`}
                  className={active ? 'btn' : 'btn-secondary'}
                >
                  {STATS_PERIOD_LABEL[p]}
                </Link>
              )
            })}
          </div>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="period" value="custom" />
            <Field label="From" name="from" type="date" defaultValue={range.from} max={range.to} />
            <Field label="To" name="to" type="date" defaultValue={range.to} min={range.from} />
            <button className="btn-secondary">Apply dates</button>
          </form>
        </div>
      </section>

      <section aria-label="Sales summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Paid revenue</p>
          <p data-testid="stats-revenue" className="mt-2 text-2xl font-bold tabular-nums text-ink">
            {formatTaka(sales.revenue)}
          </p>
          <p className="mt-1 text-xs text-neutral-600">
            {sales.bills} bill{sales.bills === 1 ? '' : 's'} · avg {formatTaka(sales.averageBill)}
          </p>
        </div>
        <div className="card p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Orders & items</p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-ink">{sales.orders} orders</p>
          <p className="mt-1 text-xs text-neutral-600">{sales.itemsSold} items sold</p>
        </div>
        <div className="card p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Discounts, service & VAT</p>
          <p className="mt-2 text-sm font-medium tabular-nums text-ink">
            Discounts {formatTaka(sales.discounts)}
          </p>
          <p className="mt-1 text-xs tabular-nums text-neutral-600">
            Service {formatTaka(sales.serviceCharge)} · VAT {formatTaka(sales.vat)}
          </p>
        </div>
        <div className="card p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Closed unpaid tabs</p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-ink">{sales.unpaidClosed}</p>
          <p className="mt-1 text-xs text-neutral-600">Walk-outs, voids or staff meals</p>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-label="Split by order type" className={CARD}>
          <h2 className={H2}>Table vs takeaway</h2>
          <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-neutral-600">Table service</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums text-ink">
                {formatTaka(sales.byKind.table.revenue)}
              </dd>
              <dd className="text-xs text-neutral-600">{sales.byKind.table.bills} bills</dd>
            </div>
            <div>
              <dt className="text-neutral-600">Takeaway counter</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums text-ink">
                {formatTaka(sales.byKind.takeaway.revenue)}
              </dd>
              <dd className="text-xs text-neutral-600">{sales.byKind.takeaway.bills} bills</dd>
            </div>
          </dl>
        </section>

        <section aria-label="By payment method" className={CARD}>
          <h2 className={H2}>Payment methods</h2>
          {sales.byMethod.length === 0 ? (
            <p className="mt-3 text-sm text-muted">No bill payments in this period.</p>
          ) : (
            <ul className="mt-4 divide-y divide-line text-sm">
              {sales.byMethod.map((row) => (
                <li key={row.method} className="flex items-center justify-between py-2">
                  <span className="font-medium text-ink">{methodLabel(row.method)}</span>
                  <span className="tabular-nums text-neutral-700">
                    {formatTaka(row.amount)} ({row.payments})
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section aria-label="Daily revenue" className={CARD}>
        <h2 className={H2}>Daily revenue</h2>
        <DailyRevenueChart days={stats.daily} />
        {stats.daily.length <= 31 && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-mist text-left text-xs font-semibold uppercase tracking-wide text-neutral-600">
                <tr>
                  <th scope="col" className="px-3 py-2">Day</th>
                  <th scope="col" className="px-3 py-2 text-right">Bills</th>
                  <th scope="col" className="px-3 py-2 text-right">Orders</th>
                  <th scope="col" className="px-3 py-2 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {stats.daily.map((d) => (
                  <tr key={d.day}>
                    <td className="px-3 py-1.5">{formatDay(d.day)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{d.bills}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{d.orders}</td>
                    <td className="px-3 py-1.5 text-right font-medium tabular-nums">{formatTaka(d.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-label="Last 12 months" className={`${CARD} overflow-hidden p-0 sm:p-0`}>
        <div className="border-b border-line px-4 py-4 sm:px-6">
          <h2 className={H2}>Last 12 months</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-mist text-left text-xs font-semibold uppercase tracking-wide text-neutral-600">
              <tr>
                <th scope="col" className="px-4 py-2.5">Month</th>
                <th scope="col" className="px-4 py-2.5 text-right">Bills</th>
                <th scope="col" className="px-4 py-2.5 text-right">Orders</th>
                <th scope="col" className="px-4 py-2.5 text-right">Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {stats.monthly.map((m) => (
                <tr key={m.month}>
                  <td className="px-4 py-2">{formatYearMonth(m.month)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{m.bills}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{m.orders}</td>
                  <td className="px-4 py-2 text-right font-medium tabular-nums">{formatTaka(m.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <AppUseSection use={stats.use} />
    </div>
  )
}
