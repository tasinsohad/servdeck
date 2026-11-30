import type { StaffText } from '@/lib/i18n/staff'
import type { TabKind } from './schemas'

/** What a name needs: an open tab, a kitchen ticket, a closed tab of the overview. */
export type TabIdentity = { kind?: TabKind; tableLabel: string; parcel?: { no: number; customerName: string } | null }

/** The parcel of a takeaway tab, or null for a table (or a takeaway tab read without its details). */
export function parcelOf(tab: TabIdentity): { no: number; customerName: string } | null {
  return tab.kind === 'takeaway' && tab.parcel ? { no: tab.parcel.no, customerName: tab.parcel.customerName } : null
}

/** "Table T4", or "Parcel #7 · Rahim", in the staff member's language. */
export function tabName(t: StaffText, tab: TabIdentity): string {
  const parcel = parcelOf(tab)
  return parcel ? t.takeaway.parcelName(parcel.no, parcel.customerName) : t.common.table(tab.tableLabel)
}
