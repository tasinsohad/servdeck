import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { loadOpenTabs } from '@/lib/orders/load'
import { kitchenColumns } from '@/lib/orders/status'
import { LiveUpdates } from '../live-updates'
import { KitchenBoard } from './kitchen-board'

export default async function KitchenPage() {
  const staff = await requireStaff(['kitchen', 'manager'])
  const supabase = await createClient()
  const [tabs, restaurant] = await Promise.all([
    loadOpenTabs(supabase, staff.restaurantId),
    supabase.from('restaurants').select('default_wait_minutes').eq('id', staff.restaurantId).single(),
  ])
  if (restaurant.error) throw restaurant.error

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Kitchen</h1>
        <LiveUpdates restaurantId={staff.restaurantId} tables={['orders']} />
      </div>
      <KitchenBoard columns={kitchenColumns(tabs)} defaultEta={restaurant.data.default_wait_minutes} />
    </div>
  )
}
