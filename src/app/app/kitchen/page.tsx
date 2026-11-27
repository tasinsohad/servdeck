import { requireStaff } from '@/lib/auth/staff'
import { loadCachedKitchenDishes } from '@/lib/app/cached-setup'
import { serverTimestamp } from '@/lib/cache'
import { createClient } from '@/lib/supabase/server'
import { loadOpenTabs } from '@/lib/orders/load'
import { kitchenColumns } from '@/lib/orders/status'
import { LiveUpdates } from '../live-updates'
import { KitchenBoard } from './kitchen-board'
import { SoldOutList } from './sold-out-list'

export default async function KitchenPage() {
  const staff = await requireStaff(['kitchen', 'manager'])
  const supabase = await createClient()
  const [tabs, dishes] = await Promise.all([
    loadOpenTabs(supabase, staff.restaurantId),
    loadCachedKitchenDishes(staff.restaurantId),
  ])
  const renderedAt = serverTimestamp()

  return (
    <div className="space-y-6 rounded-xl bg-[#0B1220] text-slate-50">
      <KitchenBoard
        columns={kitchenColumns(tabs)}
        defaultEta={staff.defaultWaitMinutes}
        soldOutCount={dishes.filter((dish) => !dish.available).length}
        restaurantName={staff.restaurantName}
        live={<LiveUpdates restaurantId={staff.restaurantId} tables={['orders', 'menu_items']} renderedAt={renderedAt} />}
      >
        <SoldOutList dishes={dishes} />
      </KitchenBoard>
    </div>
  )
}
