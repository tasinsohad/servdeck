import type { Metadata } from 'next'
import Link from 'next/link'
import { DownloadIcon, SearchIcon, StoreIcon } from '@/components/icons'
import { EmptyState, PageHeader } from '@/components/page-header'
import { Field, Select } from '@/components/field'
import { requireAdmin } from '@/lib/admin/auth'
import { formatDhaka, PLAN_LABEL, STATUS_LABEL } from '@/lib/admin/format'
import { loadRestaurants } from '@/lib/admin/load'
import { can } from '@/lib/admin/permissions'
import {
  first,
  pageCount,
  parseRestaurantQuery,
  restaurantQueryString,
  RESTAURANT_SORTS,
  RESTAURANTS_PAGE_SIZE,
  SORT_LABEL,
  SUBSCRIPTION_FILTER_LABEL,
  SUBSCRIPTION_FILTERS,
  type SearchParams,
} from '@/lib/admin/query'
import { PLANS, RESTAURANT_STATUSES } from '@/lib/admin/schemas'
import { formatIsoDay, PHASE_CHIP_CLASS, subscriptionPhaseBadge } from '@/lib/admin/subscription-format'
import { formatTaka } from '@/lib/money'
import { PlanChip, StatusChip } from '../chips'
import { OpenAccountButton } from './open-account-button'

export const metadata: Metadata = { title: 'Restaurants' }

const COLUMNS = [
  'Restaurant',
  'Owner',
  'Status',
  'Plan',
  'Subscription',
  'Signed up',
  'Tables',
  'Staff',
  'Orders (7 days)',
  'Revenue (30 days)',
  'Last activity',
]

export default async function RestaurantsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const admin = await requireAdmin()
  const params = await searchParams
  const query = parseRestaurantQuery(params)
  const list = await loadRestaurants(query)
  const pages = pageCount(list.total, RESTAURANTS_PAGE_SIZE)
  const here = (changes: Parameters<typeof restaurantQueryString>[1]) =>
    `/admin/restaurants${restaurantQueryString(query, changes)}`

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin · Restaurants"
        title="Restaurants"
        description={`${list.total} restaurant${list.total === 1 ? '' : 's'} on Servdeck. Search, filter and open one to manage it.`}
        actions={
          <>
            {can(admin.role, 'create_restaurant') && (
              <Link href="/admin/restaurants/new" className="btn">
                Create restaurant
              </Link>
            )}
            <Link href="/admin/restaurants/compare" className="btn-secondary">
              Compare
            </Link>
            <a href={`/admin/restaurants/export${restaurantQueryString(query, { page: 1 })}`} className="btn-secondary">
              <DownloadIcon />
              Download CSV
            </a>
          </>
        }
      />

      {first(params.deleted) === '1' && (
        <p role="status" className="rounded-lg border border-brand/30 bg-brand-tint px-4 py-3 text-sm font-medium text-brand-strong">
          Restaurant deleted. Its entries stay in the audit log.
        </p>
      )}

      {first(params.access) === 'ended' && (
        <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Your access to that restaurant&apos;s account has ended (it lasts 4 hours). Open it again to carry on.
        </p>
      )}

      <form
        method="get"
        role="search"
        aria-label="Find restaurants"
        className="card grid gap-3 p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))_auto] lg:items-end"
      >
        <Field label="Search" name="q" defaultValue={query.q} placeholder="Name, owner email or mobile number" />
        <Select
          label="Status"
          name="status"
          defaultValue={query.status ?? ''}
          options={[{ value: '', label: 'All statuses' }, ...RESTAURANT_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))]}
        />
        <Select
          label="Plan"
          name="plan"
          defaultValue={query.plan ?? ''}
          options={[{ value: '', label: 'All plans' }, ...PLANS.map((p) => ({ value: p, label: PLAN_LABEL[p] }))]}
        />
        <Select
          label="Subscription"
          name="subscription"
          defaultValue={query.subscription ?? ''}
          options={[
            { value: '', label: 'All states' },
            ...SUBSCRIPTION_FILTERS.map((s) => ({ value: s, label: SUBSCRIPTION_FILTER_LABEL[s] })),
          ]}
        />
        <Select
          label="Sort by"
          name="sort"
          defaultValue={query.sort}
          options={RESTAURANT_SORTS.map((s) => ({ value: s, label: SORT_LABEL[s] }))}
        />
        <button className="btn">
          <SearchIcon />
          Apply
        </button>
      </form>

      <div className="card overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
        <table className="w-full min-w-[960px] text-sm">
          <caption className="sr-only">
            Restaurants, page {query.page} of {pages}
          </caption>
          <thead className="bg-mist text-left text-xs font-semibold uppercase tracking-wide text-neutral-600">
            <tr>
              {COLUMNS.map((column) => (
                <th key={column} scope="col" className="px-4 py-3">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {list.rows.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length}>
                  <EmptyState icon={<StoreIcon className="h-5 w-5" />}>No restaurants match.</EmptyState>
                </td>
              </tr>
            ) : (
              list.rows.map((row) => (
                <tr key={row.id} className="transition-colors hover:bg-mist/60">
                  <td className="px-4 py-3">
                    <Link href={`/admin/restaurants/${row.id}`} className="font-medium text-ink hover:underline">
                      {row.name}
                    </Link>
                    <p className="font-mono text-xs text-neutral-600">{row.slug}</p>
                    {row.status === 'active' && can(admin.role, 'open_account') && (
                      <div className="mt-2">
                        <OpenAccountButton restaurantId={row.id} restaurantName={row.name} compact />
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {row.ownerName ?? '—'}
                    <p className="text-xs text-neutral-600">{row.ownerEmail ?? ''}</p>
                  </td>
                  <td className="px-4 py-3">
                    <StatusChip status={row.status} />
                  </td>
                  <td className="px-4 py-3">
                    <PlanChip plan={row.plan} />
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/admin/restaurants/${row.id}/subscription`} className={`chip ${PHASE_CHIP_CLASS[row.phase]}`}>
                      {subscriptionPhaseBadge(row.phase, row.kind)}
                    </Link>
                    {row.endsOn && <p className="mt-1 text-xs tabular-nums text-neutral-600">{formatIsoDay(row.endsOn)}</p>}
                  </td>
                  <td className="px-4 py-3 tabular-nums">{formatDhaka(row.createdAt, false)}</td>
                  <td className="px-4 py-3 tabular-nums">{row.tables}</td>
                  <td className="px-4 py-3 tabular-nums">{row.staff}</td>
                  <td className="px-4 py-3 tabular-nums">{row.orders7d}</td>
                  <td className="px-4 py-3 tabular-nums">{formatTaka(row.revenue30d)}</td>
                  <td className="px-4 py-3 tabular-nums">{formatDhaka(row.lastActivityAt)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        </div>
      <nav aria-label="Pages" className="flex items-center justify-between gap-3 border-t border-line bg-mist/50 px-4 py-3 text-sm">
        {query.page > 1 ? (
          <Link href={here({ page: query.page - 1 })} className="btn-secondary">Previous page</Link>
        ) : (
          <span />
        )}
        <span className="tabular-nums text-neutral-600">
          Page {Math.min(query.page, pages)} of {pages}
        </span>
        {query.page < pages ? (
          <Link href={here({ page: query.page + 1 })} className="btn-secondary">Next page</Link>
        ) : (
          <span />
        )}
      </nav>
      </div>
    </div>
  )
}
