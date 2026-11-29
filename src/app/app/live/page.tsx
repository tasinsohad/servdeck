import { requireStaff } from '@/lib/auth/staff'
import { serverTimestamp } from '@/lib/cache'
import { createClient } from '@/lib/supabase/server'
import { staffText } from '@/lib/i18n/staff'
import { loadActiveCalls } from '@/lib/help/load'
import { loadOpenTabs } from '@/lib/orders/load'
import { formatOrderNo } from '@/lib/orders/status'
import { LiveUpdates } from '../live-updates'
import { HelpCallsPanel, type WaiterArrivalAlert } from './help-calls-panel'
import { ReadyList } from './ready-list'
import { PushSetup } from './push-setup'
import { TabCard } from './tab-card'
import { BillPanelHost } from './bill-panel'

export default async function LiveTablesPage() {
  const staff = await requireStaff(['waiter', 'manager'])
  const t = staffText(staff.lang)
  const supabase = await createClient()
  const [tabs, calls] = await Promise.all([
    loadOpenTabs(supabase, staff.restaurantId),
    loadActiveCalls(supabase, staff.restaurantId),
  ])
  const renderedAt = serverTimestamp()
  // New tables waiting for confirmation first; otherwise in the order they opened (sort is stable).
  const waits = (tab: (typeof tabs)[number]) => tab.orders.some((order) => order.status === 'pending_confirm')
  const sorted = [...tabs].sort((a, b) => Number(waits(b)) - Number(waits(a)))
  const orderAlerts: WaiterArrivalAlert[] = sorted.flatMap((tab) =>
    tab.orders.flatMap((order) => {
      if (order.status === 'pending_confirm') {
        return [
          {
            key: `pending:${order.id}`,
            title: t.live.newTableTitle(tab.tableLabel),
            body: t.live.pendingAlertBody(formatOrderNo(order.orderNo), order.roundNo),
            tag: `order-${order.id}`,
          },
        ]
      }
      if (order.status === 'ready') {
        return [
          {
            key: `ready:${order.id}`,
            title: t.live.readyAlertTitle(tab.tableLabel),
            body: t.live.readyAlertBody(formatOrderNo(order.orderNo), order.roundNo),
            tag: `order-${order.id}`,
          },
        ]
      }
      return []
    }),
  )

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
      <ReadyList tabs={sorted} />
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-ink">
          {t.live.tables}
          <span className="text-xs font-semibold normal-case tracking-normal text-neutral-600">
            {t.live.activeCount(sorted.length)}
          </span>
        </h2>
      </div>
      <BillPanelHost tabs={sorted} isManager={staff.role === 'manager'}>
        {sorted.length === 0 ? (
          <p className="card p-4 text-sm text-neutral-500">{t.live.noOpenTables}</p>
        ) : (
          <div className="grid items-start gap-3 md:grid-cols-2">
            {sorted.map((tab) => (
              <TabCard key={tab.id} tab={tab} isManager={staff.role === 'manager'} />
            ))}
          </div>
        )}
      </BillPanelHost>
    </div>
  )
}
