import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { publicImageUrl } from '@/lib/images'
import { PageHeader } from '@/components/page-header'
import { SettingsForm } from './settings-form'
import { LogoForm } from './logo-form'

export default async function SettingsPage() {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()
  const { data: restaurant, error } = await supabase
    .from('restaurants')
    .select('name, logo_path, default_wait_minutes, confirm_first_order, ordering_paused, ordering_locked')
    .eq('id', staff.restaurantId)
    .single()
  if (error) throw error

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        eyebrow="Setup"
        title="Settings"
        titleId="settings-heading"
        description="How your restaurant takes orders, and how it looks to customers."
      />
      <section aria-labelledby="settings-heading" className="card">
        <div className="border-b border-line px-4 py-4 sm:px-6">
          <h2 className="text-base font-semibold text-ink">Ordering</h2>
          <p className="mt-0.5 text-sm text-muted">Your restaurant name, wait time and order rules.</p>
        </div>
        <div className="p-4 sm:p-6">
          <SettingsForm
            initial={{
              name: restaurant.name,
              defaultWaitMinutes: restaurant.default_wait_minutes,
              confirmFirstOrder: restaurant.confirm_first_order,
              orderingPaused: restaurant.ordering_paused,
            }}
            orderingLocked={restaurant.ordering_locked}
          />
        </div>
      </section>
      <section aria-labelledby="logo-heading" className="card">
        <div className="border-b border-line px-4 py-4 sm:px-6">
          <h2 id="logo-heading" className="text-base font-semibold text-ink">Logo</h2>
          <p className="mt-0.5 text-sm text-muted">Shown in the staff app, on the customer menu and on printed QR cards.</p>
        </div>
        <div className="p-4 sm:p-6">
          <LogoForm
            restaurantName={restaurant.name}
            logoUrl={restaurant.logo_path ? publicImageUrl(restaurant.logo_path) : null}
          />
        </div>
      </section>
    </div>
  )
}
