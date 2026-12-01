import Link from 'next/link'
import { AlertIcon, CheckIcon, HandIcon, PrinterIcon, ReceiptIcon, ChartIcon, TableIcon, TimerIcon, UsersIcon } from '@/components/icons'
import { serverTimestamp } from '@/lib/cache'
import type { Lang } from '@/lib/i18n'
import { staffDateFormat, staffText } from '@/lib/i18n/staff'
import { sortStaffCalls } from '@/lib/help/status'
import { formatTaka } from '@/lib/money'
import { loadOpenTabs } from '@/lib/orders/load'
import { tabName } from '@/lib/orders/labels'
import type { Parcel, TabKind } from '@/lib/orders/schemas'
import { formatOrderNo, kitchenColumns, type Ticket } from '@/lib/orders/status'
import { loadTodayOverview } from '@/lib/overview/load'
import type { Overview } from '@/lib/overview/schemas'
import type { createClient } from '@/lib/supabase/server'
import { claimHelpCall, completeHelpCall } from '../help/actions'
import { LiveUpdates } from '../live-updates'
import { OrderActionButton } from '../orders/order-action-button'
import { CallAge } from './call-age'
import { OverviewAlerts } from './overview-alerts'

type Client = Awaited<ReturnType<typeof createClient>>

type KitchenCounts = { new: number; preparing: number; ready: number }
type KitchenNowTicket = {
  id: string
  tableLabel: string
  kind?: TabKind
  parcel?: Parcel | null
  orderNo: number
  items: string
  status: 'accepted' | 'ready'
}

export type DashboardData = {
  overview: Overview
  kitchen: KitchenCounts
  /** Up to 3 tickets being cooked or waiting to be served, oldest first. */
  kitchenNow: KitchenNowTicket[]
}

const ticketItems = (ticket: Ticket) => ticket.items.map((line) => `${line.qty}x ${line.nameEn}`).join(', ')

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
    kitchenNow: [...columns.preparing, ...columns.ready].slice(0, 3).map((ticket) => ({
      id: ticket.id,
      tableLabel: ticket.tableLabel,
      kind: ticket.kind,
      parcel: ticket.parcel,
      orderNo: ticket.orderNo,
      items: ticketItems(ticket),
      status: ticket.status as 'accepted' | 'ready',
    })),
  }
}

const CALL_COLS = 'px-5 md:grid-cols-[5.5rem_minmax(0,1fr)_6rem_9.5rem_8rem] md:gap-x-3'

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join('')

const dateLabel = (lang: Lang) =>
  staffDateFormat(lang, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date()).replace(',', '')

/** The manager's overview: today's numbers, live calls, kitchen counts, staff on the floor. */
export function OverviewDashboard({
  lang,
  data,
  restaurantId,
  tableCount,
}: {
  lang: Lang
  data: DashboardData
  restaurantId: string
  tableCount: number | null
}) {
  const t = staffText(lang)
  const o = t.overview
  const { overview, kitchen, kitchenNow } = data
  const calls = sortStaffCalls(overview.calls)
  const escalated = calls.filter((call) => call.status === 'open' && call.escalationCount > 0).length
  const freeTables = tableCount === null ? null : Math.max(0, tableCount - overview.openTabs)
  const change =
    overview.ordersYesterday > 0
      ? Math.round(((overview.ordersToday - overview.ordersYesterday) / overview.ordersYesterday) * 100)
      : null

  const renderedAt = serverTimestamp()

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
            {o.todayDate(dateLabel(lang))}<span className="text-brand">{o.dhakaTime}</span>
          </p>
          <h1 className="page-title">{o.title}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <OverviewAlerts calls={calls} />
          <LiveUpdates
            restaurantId={restaurantId}
            tables={['orders', 'table_sessions', 'help_calls']}
            renderedAt={renderedAt}
          />
          <Link href="/app/settings" className="btn-secondary min-h-10 px-4">
            <TimerIcon aria-hidden className="h-4 w-4 text-amber-700" />
            {o.pauseOrdering}
          </Link>
          <Link href="/app/tables/print" className="btn">
            <PrinterIcon aria-hidden className="h-4 w-4" />
            {o.printQr}
          </Link>
        </div>
      </div>

      <dl className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          label={o.ordersToday}
          value={String(overview.ordersToday)}
          Icon={ReceiptIcon}
          tone="bg-brand-tint text-brand-strong"
          note={
            change === null
              ? o.noOrdersYesterday
              : o.vsYesterday(change > 0 ? '+' : '', change)
          }
          noteClass={change !== null && change > 0 ? 'font-medium text-brand-strong' : undefined}
        />
        <Kpi
          label={o.revenueToday}
          value={formatTaka(overview.revenueToday)}
          Icon={ChartIcon}
          tone="bg-brand-tint text-brand-strong"
          note={overview.paidTabsToday > 0 ? o.avgTicket(formatTaka(overview.avgTicketToday)) : o.tablesMarkedPaid}
        />
        <Kpi
          label={o.openTables}
          value={String(overview.openTabs)}
          Icon={TableIcon}
          tone="bg-blue-50 text-blue-700"
          note={freeTables === null ? o.runningTab : o.tablesFree(freeTables)}
        />
        <Kpi
          label={o.openCalls}
          value={String(calls.length)}
          Icon={HandIcon}
          tone="bg-red-50 text-red-700"
          valueClass={calls.length > 0 ? 'text-red-700' : undefined}
          note={escalated > 0 ? o.escalatedCount(escalated) : o.noneEscalated}
          noteClass={escalated > 0 ? 'font-semibold text-red-700' : undefined}
        />
      </dl>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <section aria-labelledby="calls-heading" className="card overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4">
              <h2 id="calls-heading" className="text-base font-semibold text-ink">{o.liveCalls}</h2>
              {calls.length > 0 && <span className="chip bg-red-50 text-red-700">{o.activeCount(calls.length)}</span>}
              <Link href="/app/live" className="ml-auto text-sm font-semibold text-brand hover:underline">
                {o.goToLive}
              </Link>
            </div>
            {calls.length === 0 ? (
              <p className="px-5 py-4 text-sm text-neutral-500">{o.noCalls}</p>
            ) : (
              <>
                <div aria-hidden className={`${CALL_COLS} hidden border-b border-line bg-mist py-3 text-xs font-semibold uppercase tracking-wide text-neutral-600 md:grid`}>
                  <span>{o.colTable}</span>
                  <span>{o.colRequest}</span>
                  <span>{o.colTimeWaited}</span>
                  <span>{o.colStatus}</span>
                  <span className="text-right">{o.colAction}</span>
                </div>
                <ul className="divide-y divide-line">
                  {calls.map((call) => {
                    const label = t.live.callLabel(call.tableLabel, t.common.helpTypes[call.type])
                    const isEscalated = call.status === 'open' && call.escalationCount > 0
                    return (
                      <li
                        key={call.id}
                        aria-label={label}
                        className={`${CALL_COLS} flex flex-wrap items-center gap-y-2 py-3 md:grid ${isEscalated ? 'bg-red-50/60' : ''}`}
                      >
                        <span className="flex items-center gap-2 font-semibold text-ink">
                          {isEscalated && <span aria-hidden className="h-2 w-2 rounded-full bg-red-700" />}
                          {t.common.table(call.tableLabel)}
                        </span>
                        <span className={`basis-full md:basis-auto ${isEscalated ? 'font-medium text-red-700' : 'text-ink'}`}>
                          {t.common.helpTypes[call.type]}
                        </span>
                        <span className={`tabular-nums ${isEscalated ? 'font-semibold text-red-700' : 'text-neutral-600'}`}>
                          <CallAge since={call.createdAt} />
                        </span>
                        <span className="ml-3 md:ml-0">
                          {isEscalated ? (
                            <span className="chip bg-red-700 text-white">
                              <AlertIcon aria-hidden className="h-3 w-3" />
                              {o.escalated}
                            </span>
                          ) : (
                            <span className={`chip ${call.status === 'claimed' ? 'bg-brand-tint text-brand-strong' : 'bg-amber-50 text-amber-800'}`}>
                              {call.status === 'claimed' ? o.someoneIsOnIt(call.claimedByName ?? o.someone) : o.waiting}
                            </span>
                          )}
                        </span>
                        <span className="ml-auto md:ml-0 md:justify-self-end">
                          {call.status === 'open' ? (
                            <OrderActionButton
                              action={claimHelpCall.bind(null, call.id)}
                              label={o.imOnIt}
                              className={isEscalated ? 'btn-action min-h-9 !bg-red-700 px-3 text-xs hover:!bg-red-800' : 'btn-secondary'}
                              icon={<CheckIcon aria-hidden className="h-4 w-4" />}
                            />
                          ) : (
                            <OrderActionButton action={completeHelpCall.bind(null, call.id)} label={o.callDone} className="btn-action min-h-9 px-3 text-xs" />
                          )}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </section>

          <section aria-labelledby="closed-heading" className="card overflow-hidden">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-5 py-4">
              <h2 id="closed-heading" className="text-base font-semibold text-ink">{o.recentClosed}</h2>
              <dl className="ml-auto flex flex-wrap items-center gap-4">
                <ClosedChip label={o.paidTablesToday} text={o.paid} value={overview.paidTabsToday} tone="bg-brand-tint text-brand-strong" />
                <ClosedChip label={o.closedWithoutPayment} text={o.closedWithoutPayment} value={overview.unpaidTabsToday} tone="bg-mist text-neutral-700" />
              </dl>
            </div>
            {overview.closedTabs.length === 0 ? (
              <p className="px-5 py-4 text-sm text-neutral-500">{o.noClosedTabs}</p>
            ) : (
              <div className="overflow-x-auto">
                <table aria-label={o.tabsClosedToday} className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-line bg-mist text-xs font-semibold uppercase tracking-wide text-neutral-600">
                      <th scope="col" className="px-5 py-3">{o.colTable}</th>
                      <th scope="col" className="px-5 py-3">{o.colOrder}</th>
                      <th scope="col" className="px-5 py-3">{o.colItems}</th>
                      <th scope="col" className="px-5 py-3">{o.colTotal}</th>
                      <th scope="col" className="px-5 py-3">{o.colStatus}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {overview.closedTabs.map((tab) => (
                      <tr key={tab.id}>
                        <td className="whitespace-nowrap px-5 py-3.5 font-semibold text-ink">
                          {tabName(t, {
                            kind: tab.kind,
                            tableLabel: tab.tableLabel,
                            parcel: tab.parcelNo ? { no: tab.parcelNo, customerName: tab.customerName ?? '' } : null,
                          })}
                        </td>
                        <td className="whitespace-nowrap px-5 py-3.5 font-mono text-xs text-neutral-600">
                          {tab.orderNos.length > 0 ? tab.orderNos.map(formatOrderNo).join(', ') : '—'}
                        </td>
                        <td className="px-5 py-3.5 text-ink">{tab.items || o.noOrders}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 font-semibold tabular-nums text-ink">{formatTaka(tab.total)}</td>
                        <td className="px-5 py-3.5">
                          <span className={`chip ${tab.paid ? 'bg-brand-tint text-brand-strong' : 'bg-mist text-neutral-700'}`}>
                            {tab.paid ? (tab.billNo ? t.bill.paid(tab.billNo) : o.paid) : o.closedWithoutPayment}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="border-t border-line px-5 py-3 text-xs text-neutral-500">
              {o.closedFootnote(overview.closedTabs.length)}
            </p>
          </section>
        </div>

        <div className="space-y-6">
          <section aria-labelledby="kitchen-heading" className="card p-4 sm:p-6">
            <div className="flex items-center gap-3">
              <h2 id="kitchen-heading" className="text-base font-semibold text-ink">{o.kitchenNow}</h2>
              <span className="ml-auto text-xs font-semibold text-brand">{o.liveBoard}</span>
            </div>
            <ul className="mt-4 grid grid-cols-3 gap-2 text-center">
              <KitchenCount label={o.kitchenNew} value={kitchen.new} tone="bg-mist text-neutral-700" />
              <KitchenCount label={o.kitchenPreparing} value={kitchen.preparing} tone="bg-blue-50 text-blue-700" />
              <KitchenCount label={o.kitchenReady} value={kitchen.ready} tone="bg-brand-tint text-brand-strong" />
            </ul>
            {kitchenNow.length > 0 && (
              <ul aria-label={o.recentTickets} className="mt-4 space-y-3">
                {kitchenNow.map((ticket) => (
                  <li key={ticket.id} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-mist/50 p-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink">
                        {tabName(t, ticket)} · {formatOrderNo(ticket.orderNo)}
                      </p>
                      <p className="truncate text-xs text-neutral-600">{ticket.items}</p>
                    </div>
                    <span className={`chip shrink-0 ${ticket.status === 'ready' ? 'bg-brand-tint text-brand-strong' : 'bg-blue-50 text-blue-700'}`}>
                      {ticket.status === 'ready' ? t.orders.status.ready : t.orders.status.accepted}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/app/kitchen" className="btn-secondary mt-4 w-full">
              {o.openKitchen}
            </Link>
          </section>

          <section aria-labelledby="team-heading" className="card">
            <div className="flex items-center gap-3 px-4 pt-4 sm:px-6 sm:pt-6">
              <h2 id="team-heading" className="text-base font-semibold text-ink">{o.staffOnFloor}</h2>
              <span className="ml-auto text-sm text-neutral-500">
                {o.onShiftCount(overview.staff.filter((member) => member.onShift).length)}
              </span>
            </div>
            <div className="overflow-x-auto p-2 sm:p-4">
              <table aria-label={o.waitersAndManagers} className="w-full text-left text-sm">
                <thead className="sr-only">
                  <tr>
                    <th>{o.colName}</th>
                    <th>{o.colShift}</th>
                    <th>{o.colPush}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {overview.staff.map((member) => (
                    <tr key={member.id}>
                      <td className="px-2 py-3">
                        <span className="flex items-center gap-3">
                          <span className="relative shrink-0">
                            <span aria-hidden className="grid h-9 w-9 place-items-center rounded-full border border-line bg-mist text-xs font-bold text-ink">
                              {initials(member.name)}
                            </span>
                            {member.role === 'waiter' && (
                              <span aria-hidden className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full ring-2 ring-white ${member.onShift ? 'bg-brand' : 'bg-neutral-300'}`} />
                            )}
                          </span>
                          <span>
                            <span className="block font-semibold text-ink">{member.name}</span>
                            <span className="block text-xs capitalize text-neutral-600">{t.common.roles[member.role]}</span>
                          </span>
                        </span>
                      </td>
                      <td className="px-2 py-3 text-xs text-neutral-600">
                        {member.role === 'waiter' ? (member.onShift ? t.overview.homeOnShift : o.offShift) : '—'}
                      </td>
                      <td className="px-2 py-3 text-right">
                        <span className={`chip ${member.pushDevices > 0 ? 'bg-brand-tint text-brand-strong' : 'bg-mist text-neutral-600'}`}>
                          {member.pushDevices > 0 ? o.pushOn(member.pushDevices) : o.pushNotEnabled}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="px-4 pb-4 text-xs text-neutral-500 sm:px-6 sm:pb-6">
              {o.pushFootnote}
            </p>
          </section>

          {overview.customerInsights && (
            <section aria-labelledby="repeat-customers-heading" className="card p-4 sm:p-6">
              <div className="flex items-start gap-3">
                <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-tint text-brand-strong">
                  <UsersIcon className="h-[18px] w-[18px]" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 id="repeat-customers-heading" className="text-base font-semibold text-ink">
                    {o.repeatCustomersTitle}
                  </h2>
                  <p className="mt-0.5 text-xs text-neutral-600">{o.repeatCustomersHint}</p>
                </div>
              </div>
              <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
                <div className="rounded-lg border border-line bg-mist/40 p-3">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{o.returningToday}</dt>
                  <dd className="mt-1 text-2xl font-bold tabular-nums text-ink">{overview.customerInsights.returningToday}</dd>
                  <p className="mt-0.5 text-xs text-neutral-600">
                    {o.returningTodayNote(overview.customerInsights.returningToday, overview.customerInsights.guestsToday)}
                  </p>
                </div>
                <div className="rounded-lg border border-line bg-mist/40 p-3">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{o.repeatRate30d}</dt>
                  <dd className="mt-1 text-2xl font-bold tabular-nums text-ink">{overview.customerInsights.repeatRatePct}%</dd>
                  <p className="mt-0.5 text-xs text-neutral-600">
                    {o.repeatRate30dNote(overview.customerInsights.repeatGuests30d, overview.customerInsights.uniqueGuests30d)}
                  </p>
                </div>
              </dl>
            </section>
          )}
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
      <span aria-hidden className={`absolute right-5 top-4 grid h-9 w-9 place-items-center rounded-lg ${tone}`}>
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <dd className={`mt-4 text-3xl font-bold tabular-nums ${valueClass ?? 'text-ink'}`}>{value}</dd>
      <p className={`mt-1 text-xs font-medium ${noteClass ?? 'text-neutral-600'}`}>{note}</p>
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
