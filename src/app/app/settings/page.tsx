import { loadCachedRestaurantSettings } from '@/lib/app/cached-setup'
import { staffText } from '@/lib/i18n/staff'
import { requireStaff } from '@/lib/auth/staff'
import { isLang } from '@/lib/i18n'
import { publicImageUrl } from '@/lib/images'
import { PageHeader } from '@/components/page-header'
import { SettingsForm } from './settings-form'
import { LogoForm } from './logo-form'
import { BillSettingsForm } from './bill-settings-form'
import { bpToPercent } from '@/lib/bill/schemas'

export default async function SettingsPage() {
  const staff = await requireStaff(['manager'])
  const t = staffText(staff.lang)
  const restaurant = await loadCachedRestaurantSettings(staff.restaurantId)

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        eyebrow={t.settings.eyebrow}
        title={t.settings.title}
        titleId="settings-heading"
        description={t.settings.description}
      />
      <section aria-labelledby="settings-heading" className="card">
        <div className="border-b border-line px-4 py-4 sm:px-6">
          <h2 className="text-base font-semibold text-ink">{t.settings.ordering}</h2>
          <p className="mt-0.5 text-sm text-muted">{t.settings.orderingHint}</p>
        </div>
        <div className="p-4 sm:p-6">
          <SettingsForm
            initial={{
              name: restaurant.name,
              defaultWaitMinutes: restaurant.default_wait_minutes,
              confirmFirstOrder: restaurant.confirm_first_order,
              orderingPaused: restaurant.ordering_paused,
              staffLang: isLang(restaurant.staff_lang) ? restaurant.staff_lang : 'en',
            }}
            orderingLocked={restaurant.ordering_locked}
          />
        </div>
      </section>
      <section aria-labelledby="bill-heading" className="card">
        <div className="border-b border-line px-4 py-4 sm:px-6">
          <h2 id="bill-heading" className="text-base font-semibold text-ink">{t.bill.settingsTitle}</h2>
          <p className="mt-0.5 text-sm text-muted">{t.bill.settingsHint}</p>
        </div>
        <div className="p-4 sm:p-6">
          <BillSettingsForm
            initial={{
              vatEnabled: restaurant.vat_enabled,
              vatRate: bpToPercent(restaurant.vat_rate_bp),
              vatInclusive: restaurant.vat_inclusive,
              serviceEnabled: restaurant.service_enabled,
              serviceRate: bpToPercent(restaurant.service_rate_bp),
              address: restaurant.bill_address,
              phone: restaurant.bill_phone,
              bin: restaurant.bill_bin,
              footer: restaurant.bill_footer,
            }}
          />
        </div>
      </section>
      <section aria-labelledby="logo-heading" className="card">
        <div className="border-b border-line px-4 py-4 sm:px-6">
          <h2 id="logo-heading" className="text-base font-semibold text-ink">{t.settings.logo}</h2>
          <p className="mt-0.5 text-sm text-muted">{t.settings.logoHint}</p>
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
