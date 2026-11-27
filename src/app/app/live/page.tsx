import { requireStaff } from '@/lib/auth/staff'
import { serverTimestamp } from '@/lib/cache'
import { createClient } from '@/lib/supabase/server'
import { loadActiveCalls } from '@/lib/help/load'
import { loadOpenTabs } from '@/lib/orders/load'
import { formatOrderNo } from '@/lib/orders/status'
import { LiveUpdates } from '../live-updates'
import { HelpCallsPanel, type WaiterArrivalAlert } from './help-calls-panel'
import { ReadyList } from './ready-list'
import { PushSetup } from './push-setup'
import { TabCard } from './tab-card'

export default async function LiveTablesPage() {
  const staff = await requireStaff(['waiter', 'manager'])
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
            title: `New table: ${tab.tableLabel}`,
            body: `Order ${formatOrderNo(order.orderNo)} · Round ${order.roundNo} waiting for confirmation.`,
            tag: `order-${order.id}`,
          },
        ]
      }
      if (order.status === 'ready') {
        return [
          {
            key: `ready:${order.id}`,
            title: `Ready: Table ${tab.tableLabel}`,
            body: `Order ${formatOrderNo(order.orderNo)} · Round ${order.roundNo} is ready to serve.`,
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
        <h1 className="page-title">Live tables</h1>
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
          Tables
          <span className="text-xs font-semibold normal-case tracking-normal text-neutral-600">{sorted.length} active</span>
        </h2>
      </div>
      {sorted.length === 0 ? (
        <p className="card p-4 text-sm text-neutral-500">No open tables right now.</p>
      ) : (
        <div className="grid items-start gap-3 md:grid-cols-2">
          {sorted.map((tab) => (
            <TabCard key={tab.id} tab={tab} />
          ))}
        </div>
      )}
    </div>
  )
}
