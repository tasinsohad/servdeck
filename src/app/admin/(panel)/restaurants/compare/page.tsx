import type { Metadata } from 'next'
import Link from 'next/link'
import { Field, Select } from '@/components/field'
import { PageHeader } from '@/components/page-header'
import { requireAdmin } from '@/lib/admin/auth'
import { COMPARE_SORT_LABEL, COMPARE_SORTS, parseCompareSort, sortCompareRows } from '@/lib/admin/compare'
import { formatDhaka, PLAN_LABEL } from '@/lib/admin/format'
import { loadCompareRestaurants } from '@/lib/admin/load'
import type { SearchParams } from '@/lib/admin/query'
import { parseStatsRange, STATS_PERIODS, STATS_PERIOD_LABEL } from '@/lib/admin/stats-range'
import { formatIsoDay, PHASE_CHIP_CLASS, subscriptionPhaseBadge } from '@/lib/admin/subscription-format'
import { formatTaka } from '@/lib/money'
import { PlanChip } from '../../chips'

export const metadata: Metadata = { title: 'Compare restaurants' }

export default async function CompareRestaurantsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireAdmin()
  const params = await searchParams
  const range = parseStatsRange(params)
  const sort = parseCompareSort(params)
  const rows = sortCompareRows(await loadCompareRestaurants(range.from, range.to), sort)

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin · Restaurants · Compare"
        title="Compare restaurants"
        description={`${rows.length} active or paused restaurant${rows.length === 1 ? '' : 's'} · ${formatIsoDay(range.from)} – ${formatIsoDay(range.to)}`}
        actions={
          <Link href="/admin/restaurants" className="btn-secondary">
            All restaurants
          </Link>
        }
      />

      <form method="get" className="card grid gap-3 p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto] lg:items-end">
        <Select
          label="Period"
          name="period"
          defaultValue={range.period}
          options={STATS_PERIODS.map((p) => ({ value: p, label: STATS_PERIOD_LABEL[p] }))}
        />
        <Field label="Custom from" name="from" type="date" defaultValue={range.from} />
        <Field label="Custom to" name="to" type="date" defaultValue={range.to} />
        <Select
          label="Sort by"
          name="sort"
          defaultValue={sort}
          options={COMPARE_SORTS.map((s) => ({ value: s, label: COMPARE_SORT_LABEL[s] }))}
        />
        <button className="btn">Apply</button>
      </form>

      <div className="card overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-sm">
            <thead className="bg-mist text-left text-xs font-semibold uppercase tracking-wide text-neutral-600">
              <tr>
                <th scope="col" className="px-4 py-3">Restaurant</th>
                <th scope="col" className="px-4 py-3">Plan</th>
                <th scope="col" className="px-4 py-3">Subscription</th>
                <th scope="col" className="px-4 py-3 text-right">Revenue</th>
                <th scope="col" className="px-4 py-3 text-right">Bills</th>
                <th scope="col" className="px-4 py-3 text-right">Orders</th>
                <th scope="col" className="px-4 py-3 text-right">Active days</th>
                <th scope="col" className="px-4 py-3">Last activity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-muted">
                    No restaurants to compare.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.id} className="transition-colors hover:bg-mist/60">
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/admin/restaurants/${row.id}/stats`} className="font-medium text-ink hover:underline">
                          {row.name}
                        </Link>
                        {row.quiet && (
                          <span className="chip bg-amber-50 text-amber-800">Quiet 7d+</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <PlanChip plan={row.plan} />
                      <span className="sr-only">{PLAN_LABEL[row.plan]}</span>
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/admin/restaurants/${row.id}/subscription`} className={`chip ${PHASE_CHIP_CLASS[row.phase]}`}>
                        {subscriptionPhaseBadge(row.phase, row.kind)}
                      </Link>
                      {row.endsOn && <p className="mt-1 text-xs tabular-nums text-neutral-600">Ends {formatIsoDay(row.endsOn)}</p>}
                    </td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums">{formatTaka(row.revenue)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{row.bills}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{row.orders}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{row.activeDays}</td>
                    <td className="px-4 py-3 tabular-nums">{formatDhaka(row.lastActivityAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
