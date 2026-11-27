import Link from 'next/link'
import { AlertIcon, HandIcon, ReceiptIcon, ChartIcon, TableIcon } from '@/components/icons'
import { STAFF_HELP_LABEL } from '@/lib/help/schemas'
import { sortStaffCalls } from '@/lib/help/status'
import { formatTaka } from '@/lib/money'
import { loadOpenTabs } from '@/lib/orders/load'
import { kitchenColumns } from '@/lib/orders/status'
import { loadTodayOverview } from '@/lib/overview/load'
import type { Overview } from '@/lib/overview/schemas'
import { pushStatusLabel } from '@/lib/push/status'
import type { createClient } from '@/lib/supabase/server'
import { LiveUpdates } from '../live-updates'
import { CallAge } from './call-age'

type Client = Awaited<ReturnType<typeof createClient>>

export type DashboardData = {
  overview: Overview
  kitchen: { new: number; preparing: number; ready: number }
}

/** Two aggregated RPCs in parallel (today's numbers, open tabs for the kitchen counts); no per-row queries. */
export async function loadDashboard(supabase: Client, restaurantId: string): Promise<DashboardData> {
  const [overview, tabs] = await Promise.all([
    loadTodayOverview(supabase, restaurantId),
    loadOpenTabs(supabase, restaurantId),
  ])
  const columns = kitchenColumns(tabs)
  return {
    overview,
    kitchen: { new: columns.new.length, preparing: columns.preparing.length, ready: columns.ready.length },
  }
}

const dateLabel = () =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' })
    .format(new Date())
    .replace(',', '')

/** The manager's overview: today's numbers, live calls, kitchen counts, staff on the floor. */
export function OverviewDashboard({ data, restaurantId }: { data: DashboardData; restaurantId: string }) {
  const { overview, kitchen } = data
  const calls = sortStaffCalls(overview.calls)
  const escalated = calls.filter((call) => call.status === 'open' && call.escalationCount > 0).length

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
            Today · {dateLabel()} · <span className="text-brand">Dhaka time</span>
          </p>
          <h1 className="page-title">Overview</h1>
        </div>
        <LiveUpdates restaurantId={restaurantId} tables={['orders', 'table_sessions', 'help_calls']} />
      </div>

      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Orders today" value={String(overview.ordersToday)} Icon={ReceiptIcon} tone="bg-brand-tint text-brand-strong" note="Rejected orders left out" />
        <Kpi label="Revenue today" value={formatTaka(overview.revenueToday)} Icon={ChartIcon} tone="bg-brand-tint text-brand-strong" note="Tables marked paid" />
        <Kpi label="Open tables" value={String(overview.openTabs)} Icon={TableIcon} tone="bg-blue-50 text-blue-700" note="Tables with a running tab" />
        <Kpi
          label="Open calls"
          value={String(calls.length)}
          Icon={HandIcon}
          tone="bg-red-50 text-red-700"
          valueClass={calls.length > 0 ? 'text-red-700' : undefined}
          note={escalated > 0 ? `${escalated} escalated` : 'None escalated'}
          noteClass={escalated > 0 ? 'font-medium text-red-700' : undefined}
        />
      </dl>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <section aria-labelledby="calls-heading" className="card">
            <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-4 sm:px-6">
              <h2 id="calls-heading" className="text-base font-semibold text-ink">Live calls</h2>
              {calls.length > 0 && <span className="chip bg-red-50 text-red-700">{calls.length} active</span>}
              <Link href="/app/live" className="ml-auto text-sm font-medium text-brand hover:underline">
                Go to live tables
              </Link>
            </div>
            {calls.length === 0 ? (
              <p className="px-4 py-4 text-sm text-neutral-500 sm:px-6">No one is calling right now.</p>
            ) : (
              <ul className="divide-y divide-line">
                {calls.map((call) => {
                  const label = `Table ${call.tableLabel}: ${STAFF_HELP_LABEL[call.type]}`
                  const isEscalated = call.status === 'open' && call.escalationCount > 0
                  return (
                    <li
                      key={call.id}
                      aria-label={label}
                      className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-l-4 px-4 py-3 sm:px-6 ${
                        isEscalated ? 'border-l-red-600 bg-red-50/50' : call.status === 'claimed' ? 'border-l-brand' : 'border-l-amber-400'
                      }`}
                    >
                      <span className={`font-medium ${isEscalated ? 'text-red-700' : 'text-ink'}`}>{label}</span>
                      {isEscalated && (
                        <span className="chip bg-red-700 text-white">
                          <AlertIcon className="h-3 w-3" />
                          Escalated
                        </span>
                      )}
                      <span className={`chip ${call.status === 'claimed' ? 'bg-brand-tint text-brand-strong' : 'bg-amber-50 text-amber-800'}`}>
                        {call.status === 'claimed' ? `${call.claimedByName ?? 'Someone'} is on it` : 'Waiting'}
                      </span>
                      <span className="ml-auto text-sm tabular-nums text-neutral-500">
                        <CallAge since={call.createdAt} />
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          <section aria-labelledby="closed-heading" className="card p-4 sm:p-6">
            <h2 id="closed-heading" className="text-base font-semibold text-ink">Tabs closed today</h2>
            <dl className="mt-3 flex flex-wrap gap-3">
              <ClosedChip label="Paid tables today" text="Paid" value={overview.paidTabsToday} tone="bg-brand-tint text-brand-strong" />
              <ClosedChip label="Closed without payment" text="Closed without payment" value={overview.unpaidTabsToday} tone="bg-mist text-neutral-700" />
            </dl>
            <p className="mt-3 text-sm text-neutral-500">
              Since midnight, Bangladesh time. Revenue counts paid tables only.
            </p>
          </section>
        </div>

        <div className="space-y-6">
          <section aria-labelledby="kitchen-heading" className="card p-4 sm:p-6">
            <div className="flex items-center gap-3">
              <h2 id="kitchen-heading" className="text-base font-semibold text-ink">Kitchen now</h2>
              <Link href="/app/kitchen" className="ml-auto text-sm font-medium text-brand hover:underline">
                Go to the kitchen board
              </Link>
            </div>
            <ul className="mt-4 grid grid-cols-3 gap-2 text-center">
              <KitchenCount label="New" value={kitchen.new} tone="bg-mist text-neutral-700" />
              <KitchenCount label="Preparing" value={kitchen.preparing} tone="bg-blue-50 text-blue-700" />
              <KitchenCount label="Ready" value={kitchen.ready} tone="bg-brand-tint text-brand-strong" />
            </ul>
          </section>

          <section aria-labelledby="team-heading" className="card">
            <div className="flex items-center gap-3 px-4 pt-4 sm:px-6 sm:pt-6">
              <h2 id="team-heading" className="text-base font-semibold text-ink">Staff on the floor</h2>
              <span className="ml-auto text-sm text-neutral-500">
                {overview.staff.filter((member) => member.onShift).length} on shift
              </span>
            </div>
            <div className="overflow-x-auto p-2 sm:p-4">
              <table aria-label="Waiters and managers" className="w-full text-left text-sm">
                <thead className="sr-only">
                  <tr>
                    <th>Name</th>
                    <th>Shift</th>
                    <th>Push</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {overview.staff.map((member) => (
                    <tr key={member.id}>
                      <td className="px-2 py-3">
                        <span className="block font-medium text-ink">{member.name}</span>
                        <span className="block text-xs capitalize text-neutral-500">{member.role}</span>
                      </td>
                      <td className="px-2 py-3 text-neutral-600">
                        {member.role === 'waiter' ? (
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                            <span aria-hidden className={`h-2 w-2 rounded-full ${member.onShift ? 'bg-brand' : 'bg-neutral-300'}`} />
                            {member.onShift ? 'On shift' : 'Off shift'}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-2 py-3 text-right">
                        <span className={`chip ${member.pushDevices > 0 ? 'bg-brand-tint text-brand-strong' : 'bg-mist text-neutral-600'}`}>
                          {pushStatusLabel(member.pushDevices)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="px-4 pb-4 text-xs text-neutral-500 sm:px-6 sm:pb-6">
              Without push, waiters still see calls and hear the sound while live tables is open on their phone.
            </p>
          </section>
        </div>
      </div>
    </div>
  )
}

function Kpi({
  label,
  value,
  note,
  Icon,
  tone,
  valueClass,
  noteClass,
}: {
  label: string
  value: string
  note: string
  Icon: (p: { className?: string }) => React.ReactNode
  tone: string
  valueClass?: string
  noteClass?: string
}) {
  return (
    <div role="group" aria-label={label} className="card relative p-5">
      <dt className="pr-12 text-xs font-semibold uppercase tracking-wide text-neutral-500">{label}</dt>
      <span aria-hidden className={`absolute right-5 top-4 grid h-10 w-10 place-items-center rounded-lg ${tone}`}>
        <Icon className="h-5 w-5" />
      </span>
      <dd className={`mt-4 text-4xl font-semibold tabular-nums ${valueClass ?? 'text-ink'}`}>{value}</dd>
      <p className={`mt-1 text-sm ${noteClass ?? 'text-neutral-500'}`}>{note}</p>
    </div>
  )
}

function ClosedChip({ label, text, value, tone }: { label: string; text: string; value: number; tone: string }) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-2">
      <dt className={`chip ${tone}`}>{text}</dt>
      <dd className="text-lg font-semibold tabular-nums text-ink">{value}</dd>
    </div>
  )
}

function KitchenCount({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <li className={`rounded-lg px-2 py-3 ${tone}`}>
      <span className="block text-xs font-semibold uppercase tracking-wide">{label}</span>
      <span className="block text-2xl font-semibold tabular-nums">{value}</span>
    </li>
  )
}
