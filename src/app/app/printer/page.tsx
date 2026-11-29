import { PageHeader } from '@/components/page-header'
import { requireStaff } from '@/lib/auth/staff'
import { staffText } from '@/lib/i18n/staff'
import { PrinterSetup } from './printer-setup'

/** Printer on this device: pair a Bluetooth receipt printer with this phone or tablet. Any staff role. */
export default async function PrinterPage() {
  const staff = await requireStaff()
  const t = staffText(staff.lang).bill
  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader eyebrow={t.printerEyebrow} title={t.printerTitle} description={t.printerIntro} />
      <PrinterSetup restaurantName={staff.restaurantName} />
    </div>
  )
}
