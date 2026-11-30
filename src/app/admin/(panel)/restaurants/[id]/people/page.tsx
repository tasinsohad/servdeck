import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/page-header'
import { parseId } from '@/lib/actions'
import { requireAdmin } from '@/lib/admin/auth'
import { formatDhaka } from '@/lib/admin/format'
import { loadRestaurantDetail, loadRestaurantPeople } from '@/lib/admin/load'
import { RestaurantTabs } from '../restaurant-tabs'

export const metadata: Metadata = { title: 'People' }

export default async function RestaurantPeoplePage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin()
  const { id } = await params
  const restaurantId = parseId(id)
  if (!restaurantId) notFound()

  const [detail, people] = await Promise.all([
    loadRestaurantDetail(restaurantId),
    loadRestaurantPeople(restaurantId),
  ])
  if (!detail) notFound()

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin · Restaurants · People"
        title={detail.name}
        description="Per-staff operational activity, screen visits, sign-ins, and devices seen."
        actions={
          <Link href="/admin/restaurants" className="btn-secondary">
            All restaurants
          </Link>
        }
      />
      <RestaurantTabs restaurantId={detail.id} active="people" />

      <div className="card overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-sm">
            <thead className="bg-mist text-left text-xs font-semibold uppercase tracking-wide text-neutral-600">
              <tr>
                <th scope="col" className="px-4 py-3">Staff member</th>
                <th scope="col" className="px-4 py-3">Role</th>
                <th scope="col" className="px-4 py-3 text-right">Actions</th>
                <th scope="col" className="px-4 py-3 text-right">Page views</th>
                <th scope="col" className="px-4 py-3 text-right">Sign-ins</th>
                <th scope="col" className="px-4 py-3">Last seen</th>
                <th scope="col" className="px-4 py-3">Devices</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {people.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-muted">
                    No staff members found.
                  </td>
                </tr>
              ) : (
                people.map((p) => (
                  <tr key={p.staffId} className="hover:bg-mist/40">
                    <td className="px-4 py-3 font-medium">
                      <Link
                        href={`/admin/restaurants/${detail.id}/people/${p.staffId}`}
                        className="text-brand hover:underline"
                      >
                        {p.name}
                      </Link>
                      {!p.active && (
                        <span className="ml-2 rounded bg-neutral-200 px-1.5 py-0.5 text-xs text-neutral-700">
                          Inactive
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 capitalize text-neutral-600">
                      {p.role}
                      {p.isOwner ? ' · Owner' : ''}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{p.actions}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{p.pageViews}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{p.signIns}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-neutral-600">
                      {formatDhaka(p.lastSeenAt)}
                    </td>
                    <td className="px-4 py-3 text-xs text-neutral-600">
                      {p.devices.length > 0 ? p.devices.join(', ') : '—'}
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
