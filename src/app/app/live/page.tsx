import { requireStaff } from '@/lib/auth/staff'
import { serverTimestamp } from '@/lib/cache'
import { createClient } from '@/lib/supabase/server'
import { staffText } from '@/lib/i18n/staff'
import { loadActiveCalls } from '@/lib/help/load'
import { loadOpenTabs } from '@/lib/orders/load'
import { parcelOf } from '@/lib/orders/labels'
import { sortParcels } from '@/lib/orders/parcels'
import type { OpenTab } from '@/lib/orders/schemas'
import { formatOrderNo } from '@/lib/orders/status'
import { sortByLabel } from '@/lib/tables'
import { LiveUpdates } from '../live-updates'
import { HelpCallsPanel, type WaiterArrivalAlert } from './help-calls-panel'
import { ReadyList } from './ready-list'
import { PushSetup } from './push-setup'
import { TabCard } from './tab-card'
import { BillPanelHost } from './bill-panel'
import { TakeOrderHost } from './take-order'
import { FreeTables } from './free-tables'
import { TakeawaySection } from './takeaway-section'

export default async function LiveTablesPage() {
  const staff = await requireStaff(['waiter', 'manager'])
  const t = staffText(staff.lang)
  const supabase = await createClient()
  const [tabs, calls, tables] = await Promise.all([
    loadOpenTabs(supabase, staff.restaurantId),
    loadActiveCalls(supabase, staff.restaurantId),
    supabase.from('tables').select('id, label').eq('restaurant_id', staff.restaurantId).eq('active', true),
  ])
  if (tables.error) throw tables.error
  const renderedAt = serverTimestamp()
  // New tables waiting for confirmation first; otherwise in the order they opened (sort is stable).
  const waits = (tab: OpenTab) => tab.orders.some((order) => order.status === 'pending_confirm')
  const sorted = [...tabs].sort((a, b) => Number(waits(b)) - Number(waits(a)))
  const tableTabs = sorted.filter((tab) => tab.kind !== 'takeaway')
  const parcels = sortParcels(tabs.filter((tab) => tab.kind === 'takeaway'))
  // Labels are unique per restaurant: a table with an open tab is not free.
  const busy = new Set(tableTabs.map((tab) => tab.tableLabel))
  const free = sortByLabel(tables.data.filter((table) => !busy.has(table.label)))
  const orderAlerts: WaiterArrivalAlert[] = sorted.flatMap((tab) => {
    const parcel = parcelOf(tab)
    return tab.orders.flatMap((order) => {
      if (order.status === 'pending_confirm') {
        return [
          {
            key: `pending:${order.id}`,
            title: parcel ? t.push.parcelPendingTitle(parcel.no) : t.live.newTableTitle(tab.tableLabel),
            body: t.live.pendingAlertBody(formatOrderNo(order.orderNo), order.roundNo),
            tag: `order-${order.id}`,
          },
        ]
      }
      if (order.status === 'ready') {
        return [
          {
            key: `ready:${order.id}`,
            title: parcel ? t.push.parcelReadyTitle(parcel.no) : t.live.readyAlertTitle(tab.tableLabel),
            body: t.live.readyAlertBody(formatOrderNo(order.orderNo), order.roundNo),
            tag: `order-${order.id}`,
          },
        ]
      }
      return []
    })
  })

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="page-title">{t.live.title}</h1>
        <LiveUpdates
          restaurantId={staff.restaurantId}
          tables={['orders', 'table_sessions', 'help_calls']}
          renderedAt={renderedAt}
        />
      </div>
      <PushSetup />
      <HelpCallsPanel
        calls={calls}
        staffId={staff.staffId}
        isManager={staff.role === 'manager'}
        onShift={staff.onShift}
        orderAlerts={orderAlerts}
      />
      <TakeOrderHost>
        <BillPanelHost tabs={sorted} isManager={staff.role === 'manager'}>
          <div className="space-y-6">
            {/* Parcels are handed over at the counter, not served at a table: the ready list is for tables. */}
            <ReadyList tabs={tableTabs} />
            <TakeawaySection parcels={parcels} isManager={staff.role === 'manager'} />
            <div className="flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-ink">
                {t.live.tables}
                <span className="text-xs font-semibold normal-case tracking-normal text-neutral-600">
                  {t.live.activeCount(tableTabs.length)}
                </span>
              </h2>
            </div>
            {tableTabs.length === 0 ? (
              <p className="card p-4 text-sm text-neutral-500">{t.live.noOpenTables}</p>
            ) : (
              <div className="grid items-start gap-3 md:grid-cols-2">
                {tableTabs.map((tab) => (
                  <TabCard key={tab.id} tab={tab} isManager={staff.role === 'manager'} />
                ))}
              </div>
            )}
            <FreeTables tables={free} />
          </div>
        </BillPanelHost>
      </TakeOrderHost>
    </div>
  )
}
