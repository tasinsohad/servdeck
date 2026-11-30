import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/page-header'
import { parseId } from '@/lib/actions'
import { requireAdmin } from '@/lib/admin/auth'
import { formatDhaka } from '@/lib/admin/format'
import { loadRecordHistory, loadRestaurantDetail } from '@/lib/admin/load'
import {
  activityActionLabel,
  activityActorLabel,
  describeActivityDetails,
} from '@/lib/activity/format'
import { RestaurantTabs } from '../../../restaurant-tabs'

export const metadata: Metadata = { title: 'Record history' }

const ALLOWED_TYPES = new Set([
  'order',
  'bill',
  'session',
  'help_call',
  'dish',
  'category',
  'table',
  'staff',
  'settings',
])

export default async function RecordHistoryPage({
  params,
}: {
  params: Promise<{ id: string; type: string; targetId: string }>
}) {
  await requireAdmin()
  const { id, type, targetId } = await params
  const restaurantId = parseId(id)
  const cleanTargetId = parseId(targetId)
  if (!restaurantId || !cleanTargetId || !ALLOWED_TYPES.has(type)) notFound()

  const [detail, history] = await Promise.all([
    loadRestaurantDetail(restaurantId),
    loadRecordHistory(restaurantId, type, cleanTargetId),
  ])
  if (!detail || !history) notFound()

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Admin · ${detail.name} · Record history`}
        title={history.targetLabel ?? `${type} ${history.targetId.slice(0, 8)}`}
        description="Chronological audit trail connecting related events for this record."
        actions={
          <Link href={`/admin/restaurants/${detail.id}/activity`} className="btn-secondary">
            Back to Activity
          </Link>
        }
      />
      <RestaurantTabs restaurantId={detail.id} active="activity" />

      <div className="card overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-mist text-left text-xs font-semibold uppercase tracking-wide text-neutral-600">
              <tr>
                <th scope="col" className="px-4 py-3">When</th>
                <th scope="col" className="px-4 py-3">Who</th>
                <th scope="col" className="px-4 py-3">Action</th>
                <th scope="col" className="px-4 py-3">Record</th>
                <th scope="col" className="px-4 py-3">Details</th>
                <th scope="col" className="px-4 py-3">Device</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {history.entries.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted">
                    No activity entries found for this record.
                  </td>
                </tr>
              ) : (
                history.entries.map((entry) => (
                  <tr key={entry.id} className="align-top hover:bg-mist/40">
                    <td className="whitespace-nowrap px-4 py-3 tabular-nums text-neutral-600">
                      {formatDhaka(entry.at)}
                    </td>
                    <td className="px-4 py-3">
                      {entry.staffId ? (
                        <Link
                          href={`/admin/restaurants/${detail.id}/people/${entry.staffId}`}
                          className="font-medium text-brand hover:underline"
                        >
                          {activityActorLabel(entry)}
                        </Link>
                      ) : (
                        <span>{activityActorLabel(entry)}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-medium text-ink">
                      {activityActionLabel(entry.action)}
                    </td>
                    <td className="px-4 py-3 text-neutral-600">
                      {entry.targetLabel ?? entry.targetType}
                    </td>
                    <td className="px-4 py-3 text-neutral-600">
                      {describeActivityDetails(entry.details)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-neutral-600">
                      {entry.device ?? '—'}
                    </td>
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
