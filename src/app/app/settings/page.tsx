import Link from 'next/link'
import { loadCachedRestaurantSettings } from '@/lib/app/cached-setup'
import { staffText } from '@/lib/i18n/staff'
import { requireStaff } from '@/lib/auth/staff'
import { isLang } from '@/lib/i18n'
import { publicImageUrl } from '@/lib/images'
import { AppDownload } from '@/components/app-download'
import { PageHeader } from '@/components/page-header'
import { SettingsForm } from './settings-form'
import { ShiftSettingsForm } from './shift-settings-form'
import { LogoForm } from './logo-form'
import { BillSettingsForm } from './bill-settings-form'
import { bpToPercent } from '@/lib/bill/schemas'
import { withDefaults } from '@/lib/bill/payments'
import { createClient } from '@/lib/supabase/server'
import { PaymentMethods } from './payment-methods'

export default async function SettingsPage() {
  const staff = await requireStaff(['manager'])
  const t = staffText(staff.lang)
  const restaurant = await loadCachedRestaurantSettings(staff.restaurantId)
  const supabase = await createClient()
  const { data: methodRows } = await supabase
    .from('restaurant_payment_methods')
    .select('method, enabled, account_number, account_type, qr_path')
    .eq('restaurant_id', staff.restaurantId)
  const methods = withDefaults(methodRows ?? []).map((method) => ({
    ...method,
    qrUrl: method.qrPath ? publicImageUrl(method.qrPath) : null,
  }))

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
              autoLockIdleMinutes: restaurant.auto_lock_idle_minutes,
            }}
            orderingLocked={restaurant.ordering_locked}
          />
        </div>
      </section>
      <section aria-labelledby="shift-heading" className="card">
        <div className="border-b border-line px-4 py-4 sm:px-6">
          <h2 id="shift-heading" className="text-base font-semibold text-ink">{t.settings.shiftTitle}</h2>
          <p className="mt-0.5 text-sm text-muted">{t.settings.shiftHint}</p>
        </div>
        <div className="p-4 sm:p-6">
          <ShiftSettingsForm
            defaultShiftStart={restaurant.default_shift_start}
            defaultShiftEnd={restaurant.default_shift_end}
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
      <section aria-labelledby="payments-heading" className="card">
        <div className="border-b border-line px-4 py-4 sm:px-6">
          <h2 id="payments-heading" className="text-base font-semibold text-ink">{t.bill.paymentsTitle}</h2>
          <p className="mt-0.5 text-sm text-muted">{t.bill.paymentsHint}</p>
        </div>
        <div className="p-4 sm:p-6">
          <PaymentMethods methods={methods} />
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
      <AppDownload lang={staff.lang} />
      <section aria-labelledby="subscription-heading" className="card">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div>
            <h2 id="subscription-heading" className="text-base font-semibold text-ink">
              {t.subscription.settingsCardTitle}
            </h2>
            <p className="mt-0.5 text-sm text-muted">{t.subscription.settingsCardHint}</p>
          </div>
          <Link href="/app/settings/subscription" className="btn-secondary">
            {t.subscription.viewPlan}
          </Link>
        </div>
      </section>
    </div>
  )
}
