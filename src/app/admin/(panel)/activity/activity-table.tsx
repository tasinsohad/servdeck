import Link from 'next/link'
import { EmptyState } from '@/components/page-header'
import { Field, Select } from '@/components/field'
import { ScrollTextIcon, SearchIcon } from '@/components/icons'
import { formatDhaka } from '@/lib/admin/format'
import { pageCount } from '@/lib/admin/query'
import {
  ACTIVITY_ACTION_PREFIXES,
  activityActionLabel,
  activityActorLabel,
  describeActivityDetails,
} from '@/lib/activity/format'
import {
  ACTIVITY_PAGE_SIZE,
  activityQueryString,
  type ActivityFeed,
  type ActivityQuery,
} from '@/lib/activity/schemas'

export function ActivityFeedView({
  feed,
  query,
  basePath,
  showRestaurant = true,
  staffOptions = [],
}: {
  feed: ActivityFeed
  query: ActivityQuery
  basePath: string
  showRestaurant?: boolean
  staffOptions?: Array<{ id: string; name: string }>
}) {
  const pages = pageCount(feed.total, ACTIVITY_PAGE_SIZE)
  const href = (changes: Partial<ActivityQuery>) => `${basePath}${activityQueryString(query, changes)}`

  return (
    <div className="space-y-4">
      <form
        method="get"
        role="search"
        aria-label="Filter activity"
        className="card grid gap-3 p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto] lg:items-end"
      >
        <Field label="Search" name="q" defaultValue={query.search} placeholder="Order #42, Table 4, dish…" />
        <Select
          label="Action"
          name="action"
          defaultValue={query.action ?? ''}
          options={[{ value: '', label: 'All actions' }, ...ACTIVITY_ACTION_PREFIXES]}
        />
        {staffOptions.length > 0 ? (
          <Select
            label="Person"
            name="staff"
            defaultValue={query.staff ?? ''}
            options={[{ value: '', label: 'Everyone' }, ...staffOptions.map((s) => ({ value: s.id, label: s.name }))]}
          />
        ) : (
          <Field label="From" name="from" type="date" defaultValue={query.from ?? ''} />
        )}
        <Field label={staffOptions.length > 0 ? 'From' : 'To'} name={staffOptions.length > 0 ? 'from' : 'to'} type="date" defaultValue={(staffOptions.length > 0 ? query.from : query.to) ?? ''} />
        <button className="btn">
          <SearchIcon />
          Apply
        </button>
      </form>

      <div className="card overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-sm">
            <caption className="sr-only">
              Activity log, page {query.page} of {pages}
            </caption>
            <thead className="bg-mist text-left text-xs font-semibold uppercase tracking-wide text-neutral-600">
              <tr>
                <th scope="col" className="px-4 py-3">When</th>
                {showRestaurant && <th scope="col" className="px-4 py-3">Restaurant</th>}
                <th scope="col" className="px-4 py-3">Who</th>
                <th scope="col" className="px-4 py-3">Action</th>
                <th scope="col" className="px-4 py-3">Target</th>
                <th scope="col" className="px-4 py-3">Details</th>
                <th scope="col" className="px-4 py-3">Device</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {feed.rows.length === 0 ? (
                <tr>
                  <td colSpan={showRestaurant ? 7 : 6} className="px-4 py-10">
                    <EmptyState icon={<ScrollTextIcon className="h-6 w-6" />}>
                      <p className="font-semibold text-ink">No activity matching these filters</p>
                      <p className="mt-1 text-sm text-neutral-600">
                        Actions taken by staff, guests, and Servdeck appear here as they happen.
                      </p>
                    </EmptyState>
                  </td>
                </tr>
              ) : (
                feed.rows.map((row) => {
                  const restId = row.restaurantId ?? query.restaurant
                  return (
                    <tr key={row.id} className="align-top hover:bg-mist/40">
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums text-neutral-600">
                        {formatDhaka(row.at)}
                      </td>
                      {showRestaurant && (
                        <td className="px-4 py-3">
                          {restId ? (
                            <Link
                              href={`/admin/restaurants/${restId}/activity`}
                              className="font-medium text-ink hover:text-brand hover:underline"
                            >
                              {row.restaurantName ?? 'Restaurant'}
                            </Link>
                          ) : (
                            'Platform'
                          )}
                        </td>
                      )}
                      <td className="px-4 py-3">
                        {restId && row.staffId ? (
                          <Link
                            href={`/admin/restaurants/${restId}/people/${row.staffId}`}
                            className="font-medium text-brand hover:underline"
                          >
                            {activityActorLabel(row)}
                          </Link>
                        ) : (
                          <span>{activityActorLabel(row)}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-medium text-ink">
                        {activityActionLabel(row.action)}
                      </td>
                      <td className="px-4 py-3">
                        {restId && row.targetId && row.targetType !== 'auth' && row.targetType !== 'export' ? (
                          <Link
                            href={`/admin/restaurants/${restId}/history/${row.targetType}/${row.targetId}`}
                            className="font-medium text-brand hover:underline"
                          >
                            {row.targetLabel ?? row.targetId}
                          </Link>
                        ) : (
                          <span>{row.targetLabel ?? '—'}</span>
                        )}
                      </td>
                      <td className="max-w-xs px-4 py-3 text-neutral-600">
                        <details>
                          <summary className="cursor-pointer truncate">{describeActivityDetails(row.details)}</summary>
                          <pre className="mt-2 overflow-x-auto rounded bg-mist p-2 text-xs text-ink">
                            {JSON.stringify(row.details, null, 2)}
                          </pre>
                        </details>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-neutral-600">
                        {row.device ?? '—'}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <div className="flex items-center justify-between border-t border-line px-4 py-3 text-sm">
            <span className="text-muted">
              Page {query.page} of {pages} ({feed.total} total)
            </span>
            <div className="flex gap-2">
              {query.page > 1 && (
                <Link href={href({ page: query.page - 1 })} className="btn-secondary">
                  Previous
                </Link>
              )}
              {query.page < pages && (
                <Link href={href({ page: query.page + 1 })} className="btn-secondary">
                  Next
                </Link>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
