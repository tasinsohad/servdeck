import Link from 'next/link'
import { PageHeader } from '@/components/page-header'
import { PrinterIcon } from '@/components/icons'
import { requireStaff } from '@/lib/auth/staff'
import { staffText } from '@/lib/i18n/staff'
import { LanguageMenu } from '../language-menu'
import { ShiftSettingsCard } from '../shift-settings-card'

export default async function AccountSettingsPage() {
  const staff = await requireStaff()
  const t = staffText(staff.lang)

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        eyebrow={`${staff.name} · ${t.common.roles[staff.role]}`}
        title={t.account.mySettings}
      />
      {staff.role === 'waiter' && (
        <ShiftSettingsCard
          onShift={staff.onShift}
          shiftSource={staff.shiftSource}
          shiftStart={staff.shiftStart}
          shiftEnd={staff.shiftEnd}
          defaultShiftStart={staff.defaultShiftStart}
          defaultShiftEnd={staff.defaultShiftEnd}
          effectiveShiftStart={staff.effectiveShiftStart}
          effectiveShiftEnd={staff.effectiveShiftEnd}
          usesDefaultShift={staff.usesDefaultShift}
        />
      )}
      <section aria-labelledby="account-prefs-heading" className="card max-w-lg space-y-4 p-4 sm:p-6">
        <h2 id="account-prefs-heading" className="text-base font-semibold text-ink">
          {t.account.preferencesTitle}
        </h2>
        <LanguageMenu personal={staff.personalLang} restaurantDefault={staff.restaurantLang} />
        <div className="flex flex-wrap gap-2 pt-1">
          <Link href="/app/printer" className="btn-secondary">
            <PrinterIcon />
            {t.bill.printerLink}
          </Link>
          {staff.role === 'manager' && (
            <Link href="/app/settings" className="btn-secondary">
              {t.account.restaurantSettings}
            </Link>
          )}
        </div>
      </section>
    </div>
  )
}
