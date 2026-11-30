import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/page-header'
import { parseId } from '@/lib/actions'
import { requireAdmin } from '@/lib/admin/auth'
import { formatDhaka } from '@/lib/admin/format'
import { loadPersonActivity } from '@/lib/admin/load'
import { activityActionLabel, describeActivityDetails } from '@/lib/activity/format'
import { RestaurantTabs } from '../../restaurant-tabs'

export const metadata: Metadata = { title: 'Person activity' }

export default async function PersonActivityPage({
  params,
}: {
  params: Promise<{ id: string; staffId: string }>
}) {
  await requireAdmin()
  const { id, staffId } = await params
  const restaurantId = parseId(id)
  const cleanStaffId = parseId(staffId)
  if (!restaurantId || !cleanStaffId) notFound()

  const person = await loadPersonActivity(restaurantId, cleanStaffId)
  if (!person) notFound()

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Admin · ${person.restaurantName} · People`}
        title={person.name}
        description={`${person.role}${person.active ? '' : ' (inactive)'} · First seen ${formatDhaka(person.firstSeenAt)} · Last seen ${formatDhaka(person.lastSeenAt)}`}
        actions={
          <Link href={`/admin/restaurants/${person.restaurantId}/people`} className="btn-secondary">
            Back to People
          </Link>
        }
      />
      <RestaurantTabs restaurantId={person.restaurantId} active="people" />

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Days active</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{person.daysActive}</p>
        </div>
        <div className="card p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Sign-ins</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{person.signIns}</p>
        </div>
        <div className="card p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Recorded actions</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{person.actions}</p>
        </div>
        <div className="card p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Devices used</p>
          <p className="mt-1 text-sm font-medium text-ink">
            {person.devices.length > 0 ? person.devices.join(', ') : '—'}
          </p>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card overflow-hidden shadow-sm">
          <div className="border-b border-line px-4 py-3">
            <h2 className="text-base font-semibold text-ink">Most visited screens</h2>
          </div>
          <table className="w-full text-sm">
            <thead className="bg-mist text-left text-xs uppercase text-neutral-600">
              <tr>
                <th scope="col" className="px-4 py-2.5">Screen</th>
                <th scope="col" className="px-4 py-2.5 text-right">Visits</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {person.topScreens.length === 0 ? (
                <tr><td colSpan={2} className="px-4 py-6 text-center text-muted">No screen visits yet.</td></tr>
              ) : (
                person.topScreens.map((s) => (
                  <tr key={s.name}>
                    <td className="px-4 py-2.5 font-medium text-ink">{s.name}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{s.visits}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>

        <section className="card overflow-hidden shadow-sm">
          <div className="border-b border-line px-4 py-3">
            <h2 className="text-base font-semibold text-ink">Top controls tapped</h2>
          </div>
          <table className="w-full text-sm">
            <thead className="bg-mist text-left text-xs uppercase text-neutral-600">
              <tr>
                <th scope="col" className="px-4 py-2.5">Control</th>
                <th scope="col" className="px-4 py-2.5 text-right">Taps</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {person.topTaps.length === 0 ? (
                <tr><td colSpan={2} className="px-4 py-6 text-center text-muted">No control taps yet.</td></tr>
              ) : (
                person.topTaps.map((tap) => (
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
          <h2 className="text-base font-semibold text-ink">Recent actions</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-sm">
            <thead className="bg-mist text-left text-xs uppercase text-neutral-600">
              <tr>
                <th scope="col" className="px-4 py-2.5">When</th>
                <th scope="col" className="px-4 py-2.5">Action</th>
                <th scope="col" className="px-4 py-2.5">Target</th>
                <th scope="col" className="px-4 py-2.5">Details</th>
                <th scope="col" className="px-4 py-2.5">Device</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {person.recentActions.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-muted">No actions recorded yet.</td></tr>
              ) : (
                person.recentActions.map((a) => (
                  <tr key={a.id}>
                    <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-neutral-600">
                      {formatDhaka(a.at)}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-ink">{activityActionLabel(a.action)}</td>
                    <td className="px-4 py-2.5">
                      {a.targetId && a.targetType !== 'auth' ? (
                        <Link
                          href={`/admin/restaurants/${person.restaurantId}/history/${a.targetType}/${a.targetId}`}
                          className="text-brand hover:underline"
                        >
                          {a.targetLabel ?? a.targetId}
                        </Link>
                      ) : (
                        <span>{a.targetLabel ?? '—'}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-neutral-600">{describeActivityDetails(a.details)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs text-neutral-600">{a.device ?? '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
