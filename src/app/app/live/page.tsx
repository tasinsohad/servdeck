import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { loadActiveCalls } from '@/lib/help/load'
import { loadOpenTabs } from '@/lib/orders/load'
import { LiveUpdates } from '../live-updates'
import { HelpCallsPanel } from './help-calls-panel'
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
      <div className="flex flex-wrap items-center gap-3">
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
      {sorted.length === 0 ? (
        <p className="card p-4 text-sm text-neutral-500">No open tables right now.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {sorted.map((tab) => (
            <TabCard key={tab.id} tab={tab} />
          ))}
        </div>
      )}
    </div>
  )
}
