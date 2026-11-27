import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { loadOpenTabs } from '@/lib/orders/load'
import { kitchenColumns } from '@/lib/orders/status'
import { LiveUpdates } from '../live-updates'
import { KitchenBoard } from './kitchen-board'
import { SoldOutList } from './sold-out-list'

export default async function KitchenPage() {
  const staff = await requireStaff(['kitchen', 'manager'])
  const supabase = await createClient()
  const [tabs, restaurant, dishes] = await Promise.all([
    loadOpenTabs(supabase, staff.restaurantId),
    supabase.from('restaurants').select('default_wait_minutes').eq('id', staff.restaurantId).single(),
    supabase
      .from('menu_items')
      .select('id, name_en, available')
      .eq('restaurant_id', staff.restaurantId)
      .order('name_en')
      .order('id'),
  ])
  if (restaurant.error) throw restaurant.error
  if (dishes.error) throw dishes.error

  return (
    <div className="space-y-6 rounded-xl bg-[#0B1220] p-4 text-slate-50 sm:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="page-title !text-slate-50">Kitchen</h1>
        <LiveUpdates restaurantId={staff.restaurantId} tables={['orders', 'menu_items']} />
      </div>
      <KitchenBoard columns={kitchenColumns(tabs)} defaultEta={restaurant.data.default_wait_minutes} />
      <SoldOutList dishes={dishes.data} />
    </div>
  )
}
