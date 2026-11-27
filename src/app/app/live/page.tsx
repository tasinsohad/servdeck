import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { loadActiveCalls } from '@/lib/help/load'
import { loadOpenTabs } from '@/lib/orders/load'
import { LiveUpdates } from '../live-updates'
import { HelpCallsPanel } from './help-calls-panel'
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
  // New tables waiting for confirmation first; otherwise in the order they opened (sort is stable).
  const waits = (tab: (typeof tabs)[number]) => tab.orders.some((order) => order.status === 'pending_confirm')
  const sorted = [...tabs].sort((a, b) => Number(waits(b)) - Number(waits(a)))

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="page-title">Live tables</h1>
        <LiveUpdates restaurantId={staff.restaurantId} tables={['orders', 'table_sessions', 'help_calls']} />
      </div>
      <PushSetup />
      <HelpCallsPanel
        calls={calls}
        staffId={staff.staffId}
        isManager={staff.role === 'manager'}
        onShift={staff.onShift}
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
