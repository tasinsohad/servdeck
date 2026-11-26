import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { SettingsForm } from './settings-form'

export default async function SettingsPage() {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()
  const { data: restaurant, error } = await supabase
    .from('restaurants')
    .select('name, default_wait_minutes, confirm_first_order, ordering_paused')
    .eq('id', staff.restaurantId)
    .single()
  if (error) throw error

  return (
    <section className="max-w-md">
      <h1 className="mb-4 text-xl font-semibold">Settings</h1>
      <SettingsForm
        initial={{
          name: restaurant.name,
          defaultWaitMinutes: restaurant.default_wait_minutes,
          confirmFirstOrder: restaurant.confirm_first_order,
          orderingPaused: restaurant.ordering_paused,
        }}
      />
    </section>
  )
}
