import { fail } from '@/lib/actions'
import { unstable_cache } from 'next/cache'
import { CUSTOMER_MENU_TAG } from '@/lib/cache'
import { readGuestDeviceId } from '@/lib/orders/guest-device'
import { createPublicClient } from '@/lib/supabase/public'
import { createClient } from '@/lib/supabase/server'
import { dictionaries, type Lang } from '@/lib/i18n'
import { parseCustomerMenu } from '@/lib/menu/parse'
import type { CustomerMenu } from '@/lib/menu/types'
import { guestBillSchema, parseTabSnapshot, type TabSnapshot } from '@/lib/orders/schemas'

export type CustomerPage = { kind: 'menu'; menu: CustomerMenu } | { kind: 'notice'; title: string; body: string }

const fetchCachedMenu = unstable_cache(
  async (qrCode: string): Promise<CustomerMenu | null> => {
    const supabase = createPublicClient()
    const { data, error } = await supabase.rpc('get_menu_by_qr', { p_code: qrCode })
    if (error) throw error
    return parseCustomerMenu(data)
  },
  ['customer-menu'],
  { tags: [CUSTOMER_MENU_TAG], revalidate: 15 },
)

/** The menu behind a QR code, or the notice to show instead (unknown or disabled code, suspended or closed restaurant). */
export async function loadCustomerMenu(qrCode: string, lang: Lang): Promise<CustomerPage> {
  const t = dictionaries[lang]
  const menu = await fetchCachedMenu(qrCode)
  if (menu) return { kind: 'menu', menu }

  // No menu: tell a suspended or closed restaurant apart from an unknown or disabled code.
  const supabase = await createClient()
  const { data: tables, error: tableError } = await supabase.rpc('get_table_by_qr', { p_code: qrCode })
  if (tableError) throw tableError
  const table = tables?.[0]
  if (table && table.restaurant_status !== 'active') {
    return { kind: 'notice', title: t.restaurantUnavailable(table.restaurant_name), body: t.askStaff }
  }
  return { kind: 'notice', title: t.codeInactive, body: t.askStaff }
}

/** The open tab of the table behind a QR code, its running bill and the server clock; null for an unknown or disabled code. */
export async function loadTab(qrCode: string): Promise<TabSnapshot | null> {
  const [supabase, deviceId] = await Promise.all([createClient(), readGuestDeviceId()])
  const [tab, bill] = await Promise.all([
    supabase.rpc('get_tab_by_qr', deviceId ? { p_code: qrCode, p_device_id: deviceId } : { p_code: qrCode }),
    supabase.rpc('get_bill_by_qr', { p_code: qrCode }),
  ])
  if (tab.error) throw tab.error
  const snapshot = parseTabSnapshot(tab.data)
  if (!snapshot) return null
  // Closed/settled visits hide any new party's open tab and bill at the same table.
  if (!snapshot.tab) return { ...snapshot, bill: null }
  if (deviceId && !snapshot.lock) {
    const { createAdminClient } = await import('@/lib/supabase/admin')
    const { error: attachError } = await createAdminClient().rpc('attach_device_to_tab', {
      p_code: qrCode,
      p_device_id: deviceId,
    })
    if (attachError) fail('attach guest device', attachError)
  }
  // The bill is an extra: if it fails or is malformed the guest still sees the tab (with the plain total).
  if (bill.error) {
    fail('read bill', bill.error)
    return { ...snapshot, bill: null }
  }
  const parsed = guestBillSchema.nullable().safeParse(bill.data ?? null)
  if (!parsed.success) {
    fail('parse bill', { message: parsed.error.message })
    return { ...snapshot, bill: null }
  }
  return { ...snapshot, bill: parsed.data }
}
