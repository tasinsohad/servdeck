import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { AlertIcon, ReceiptIcon } from '@/components/icons'
import { EmptyState, PageHeader } from '@/components/page-header'
import { TextArea } from '@/components/field'
import { requireAdmin } from '@/lib/admin/auth'
import { auditActionLabel, describeChange, formatDhaka, STATUS_LABEL } from '@/lib/admin/format'
import { loadPlatformSettings, loadRestaurantDetail } from '@/lib/admin/load'
import { can } from '@/lib/admin/permissions'
import type { RestaurantDetail } from '@/lib/admin/schemas'
import { usageRows, usageTone } from '@/lib/admin/usage'
import { parseId } from '@/lib/actions'
import { publicImageUrl } from '@/lib/images'
import { formatTaka } from '@/lib/money'
import { STAFF_STATUS_LABEL } from '@/lib/orders/status'
import { AdminActionForm } from '../../admin-action-form'
import { PlanChip, StatusChip } from '../../chips'
import { OpenAccountButton } from '../open-account-button'
import { AccountActions } from './account-actions'
import { addNote } from './actions'
import { OwnerLogin } from './owner-login'
import { RestaurantTabs } from './restaurant-tabs'
import { StaffTable } from './staff-table'
import { PHASE_CHIP_CLASS, subscriptionPhaseBadge } from '@/lib/admin/subscription-format'

export const metadata: Metadata = { title: 'Restaurant' }

const CARD = 'card p-4 shadow-sm sm:p-6'
const H2 = 'text-base font-semibold text-ink'

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wider text-neutral-600">{label}</dt>
      <dd className="mt-0.5 text-sm tabular-nums text-ink">{value}</dd>
    </div>
  )
}

/** Why this restaurant cannot import menus right now, if it can't: Servdeck's switch first, then its own. */
function aiImportNote(platformOn: boolean, restaurantOn: boolean): string {
  if (!platformOn) return ' (AI menu import is off for all restaurants)'
  return restaurantOn ? '' : ' (AI menu import is off)'
}

function orderingText(d: RestaurantDetail): string {
  if (d.settings.orderingLocked) return 'Paused by Servdeck'
  return d.settings.orderingPaused ? 'Paused by the restaurant' : 'Taking orders'
}

export default async function RestaurantDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin()
  const { id } = await params
  const restaurantId = parseId(id)
  if (!restaurantId) notFound()
  // The platform settings too: AI menu import needs Servdeck's switch as well as the restaurant's own.
  const [d, platform] = await Promise.all([loadRestaurantDetail(restaurantId), loadPlatformSettings()])
  if (!d) notFound()

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin · Restaurants"
        title={d.name}
        lead={
          d.logoPath ? (
            <Image
              src={publicImageUrl(d.logoPath)}
              alt={`${d.name} logo`}
              width={48}
              height={48}
              sizes="48px"
              className="h-12 w-12 shrink-0 rounded-lg border border-line bg-white object-contain"
            />
          ) : (
            <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-mist text-lg font-semibold text-neutral-600">
              {d.name.trim().charAt(0).toUpperCase()}
            </span>
          )
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusChip status={d.status} testId="restaurant-status" />
            <PlanChip plan={d.plan} />
            <Link
              href={`/admin/restaurants/${d.id}/subscription`}
              className={`chip ${PHASE_CHIP_CLASS[d.subscription.phase]}`}
            >
              {subscriptionPhaseBadge(d.subscription.phase, d.subscription.kind)}
            </Link>
            <span>Signed up {formatDhaka(d.createdAt, false)}</span>
          </span>
        }
        actions={
          <>
            <Link href="/admin/restaurants" className="btn-secondary">All restaurants</Link>
            <Link href={`/admin/audit?restaurant=${d.id}`} className="btn-secondary">Audit log for this restaurant</Link>
            {d.status === 'active' && can(admin.role, 'open_account') && (
              <OpenAccountButton restaurantId={d.id} restaurantName={d.name} />
            )}
          </>
        }
      />

      <RestaurantTabs restaurantId={d.id} active="overview" />

      {d.status !== 'active' && (
        <p role="note" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
          {STATUS_LABEL[d.status]}
          {d.statusChangedAt ? ` since ${formatDhaka(d.statusChangedAt)}` : ''}
          {d.statusReason ? ` — ${d.statusReason}` : ''}. Staff can&apos;t use Servdeck and customers see “temporarily
          unavailable”.</span>
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-6">
          <section aria-label="Profile" className={CARD}>
            <h2 className={H2}>Profile</h2>
            <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
              <Item label="Owner" value={d.owner?.name ?? 'No owner account'} />
              <Item label="Owner email" value={d.owner?.email ?? '—'} />
              <Item label="Owner last sign-in" value={formatDhaka(d.owner?.lastSignInAt ?? null)} />
              <Item label="Web address" value={d.slug} />
              <Item label="Default wait" value={`${d.settings.defaultWaitMinutes} minutes`} />
              <Item label="Waiter confirms first order" value={d.settings.confirmFirstOrder ? 'Yes' : 'No'} />
              <Item label="Ordering" value={orderingText(d)} />
              <Item label="AI menu import" value={d.settings.aiImportEnabled ? 'On' : 'Off'} />
            </dl>
          </section>

          <section aria-label="Usage and limits" className={CARD}>
            <h2 className={H2}>Usage and limits</h2>
            <ul className="mt-4 space-y-3">
              {usageRows(d.usage, d.limits).map((row) => (
                <li key={row.kind}>
                  <div className="flex justify-between gap-3 text-sm">
                    <span>{row.label}</span>
                    <span className="tabular-nums text-neutral-700">
                      {row.used} of {row.max}
                    </span>
                  </div>
                  <div aria-hidden className="mt-1 h-2 rounded-full bg-mist">
                    <div className={`h-2 rounded-full ${usageTone(row.percent)}`} style={{ width: `${row.percent}%` }} />
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-muted">
              AI menu imports this month:{' '}
              <span className="tabular-nums">
                {d.aiImportsThisMonth} of {d.limits.aiImportsPerMonth}
              </span>
              {aiImportNote(platform.ai.enabled, d.settings.aiImportEnabled)}.
            </p>
          </section>

          <section aria-label="Staff" className="card overflow-hidden shadow-sm">
            <h2 className={`${H2} border-b border-line px-4 py-4 sm:px-6`}>Staff</h2>
            <div>
              <StaffTable restaurantId={d.id} staff={d.staff} role={admin.role} />
            </div>
          </section>

          <section aria-label="Tables and menu" className={CARD}>
            <h2 className={H2}>Tables and menu</h2>
            <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-4">
              <Item label="Active tables" value={`${d.tables.active} of ${d.tables.total}`} />
              <Item label="Categories" value={String(d.menu.categories)} />
              <Item label="Dishes" value={String(d.menu.dishes)} />
              <Item label="Unavailable now" value={String(d.menu.unavailable)} />
            </dl>
            {d.menu.byCategory.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-2">
                {d.menu.byCategory.map((category, i) => (
                  <li key={`${category.name}-${i}`} className="chip bg-mist text-neutral-700">
                    {category.name} · {category.dishes}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Orders" className={CARD}>
            <h2 className={H2}>Orders</h2>
            <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Item label="Orders today" value={String(d.today.orders)} />
              <Item label="Paid today" value={formatTaka(d.today.revenue)} />
              <Item label="Open tables" value={String(d.today.openTabs)} />
              <Item label="Open help calls" value={String(d.today.openCalls)} />
            </dl>
            {d.recentOrders.length === 0 ? (
              <EmptyState icon={<ReceiptIcon className="h-5 w-5" />}>No orders yet.</EmptyState>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead className="bg-mist text-left text-xs font-semibold uppercase tracking-wide text-neutral-600">
                    <tr>
                      <th scope="col" className="px-4 py-3">Order</th>
                      <th scope="col" className="px-4 py-3">Placed</th>
                      <th scope="col" className="px-4 py-3">Table</th>
                      <th scope="col" className="px-4 py-3">Round</th>
                      <th scope="col" className="px-4 py-3">Status</th>
                      <th scope="col" className="px-4 py-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {d.recentOrders.map((order) => (
                      <tr key={order.id} className="transition-colors hover:bg-mist/60">
                        <td className="px-4 py-3 font-mono text-xs tabular-nums">#{order.orderNo}</td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums">{formatDhaka(order.placedAt)}</td>
                        <td className="px-4 py-3">{order.tableLabel}</td>
                        <td className="px-4 py-3 tabular-nums">{order.roundNo}</td>
                        <td className="px-4 py-3">{STAFF_STATUS_LABEL[order.status]}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{formatTaka(order.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-label="Internal notes" className={`${CARD} space-y-4`}>
            <div>
              <h2 className={H2}>Internal notes</h2>
              <p className="text-sm text-muted">Only Servdeck admins see these.</p>
            </div>
            <AdminActionForm label="Add note" tone="primary" reason={false} action={addNote.bind(null, d.id)}>
              <TextArea label="Note" name="body" rows={3} maxLength={2000} required />
            </AdminActionForm>
            {d.notes.length === 0 ? (
              <p className="text-sm text-muted">No notes yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {d.notes.map((note) => (
                  <li key={note.id} className="py-3">
                    <p className="whitespace-pre-wrap text-sm text-ink">{note.body}</p>
                    <p className="mt-1 text-xs text-neutral-600">
                      {note.adminEmail} · {formatDhaka(note.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Recent admin activity" className={CARD}>
            <div className="flex items-center justify-between gap-3">
              <h2 className={H2}>Recent admin activity</h2>
              <Link href={`/admin/audit?restaurant=${d.id}`} className="text-sm font-medium text-brand hover:underline">
                See all
              </Link>
            </div>
            {d.audit.length === 0 ? (
              <p className="mt-3 text-sm text-muted">No admin actions yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line">
                {d.audit.map((entry) => {
                  const change = describeChange(entry.before, entry.after)
                  return (
                    <li key={entry.id} className="py-3 text-sm">
                      <p>
                        <span className="font-medium text-ink">{auditActionLabel(entry.action)}</span>
                        <span className="text-neutral-600"> · {entry.adminEmail ?? 'unknown admin'}</span>
                      </p>
                      {entry.reason && <p className="text-neutral-700">{entry.reason}</p>}
                      {change && <p className="text-xs text-neutral-600">{change}</p>}
                      <p className="font-mono text-xs tabular-nums text-neutral-600">{formatDhaka(entry.createdAt)}</p>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>

        <aside aria-label="Account actions" className="space-y-6">
          <OwnerLogin detail={d} role={admin.role} />
          <AccountActions detail={d} role={admin.role} />
        </aside>
      </div>
    </div>
  )
}
