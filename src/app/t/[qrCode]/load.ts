import { createClient } from '@/lib/supabase/server'
import { dictionaries, type Lang } from '@/lib/i18n'
import { parseCustomerMenu } from '@/lib/menu/parse'
import type { CustomerMenu } from '@/lib/menu/types'
import { parseTabSnapshot, type TabSnapshot } from '@/lib/orders/schemas'

export type CustomerPage = { kind: 'menu'; menu: CustomerMenu } | { kind: 'notice'; title: string; body: string }

/** The menu behind a QR code, or the notice to show instead (unknown or disabled code, suspended or closed restaurant). */
export async function loadCustomerMenu(qrCode: string, lang: Lang): Promise<CustomerPage> {
  const t = dictionaries[lang]
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_menu_by_qr', { p_code: qrCode })
  if (error) throw error
  const menu = parseCustomerMenu(data)
  if (menu) return { kind: 'menu', menu }

  // No menu: tell a suspended or closed restaurant apart from an unknown or disabled code.
  const { data: tables, error: tableError } = await supabase.rpc('get_table_by_qr', { p_code: qrCode })
  if (tableError) throw tableError
  const table = tables?.[0]
  if (table && table.restaurant_status !== 'active') {
    return { kind: 'notice', title: t.restaurantUnavailable(table.restaurant_name), body: t.askStaff }
  }
  return { kind: 'notice', title: t.codeInactive, body: t.askStaff }
}

/** The open tab of the table behind a QR code plus the server clock; null for an unknown or disabled code. */
export async function loadTab(qrCode: string): Promise<TabSnapshot | null> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_tab_by_qr', { p_code: qrCode })
  if (error) throw error
  return parseTabSnapshot(data)
}
