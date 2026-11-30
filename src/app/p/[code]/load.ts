import { unstable_cache } from 'next/cache'
import { CUSTOMER_MENU_TAG } from '@/lib/cache'
import { parseId } from '@/lib/actions'
import { dictionaries, type Lang } from '@/lib/i18n'
import { parseCustomerMenu } from '@/lib/menu/parse'
import type { CustomerMenu } from '@/lib/menu/types'
import { parseParcelSnapshot, type ParcelSnapshot } from '@/lib/orders/parcels'
import { createPublicClient } from '@/lib/supabase/public'
import { createClient } from '@/lib/supabase/server'

export type CounterPage = { kind: 'menu'; menu: CustomerMenu } | { kind: 'notice'; title: string; body: string }

const fetchCachedCounterMenu = unstable_cache(
  async (code: string): Promise<CustomerMenu | null> => {
    const supabase = createPublicClient()
    const { data, error } = await supabase.rpc('get_menu_by_counter_qr', { p_code: code })
    if (error) throw error
    return parseCustomerMenu(data)
  },
  ['customer-counter-menu'],
  { tags: [CUSTOMER_MENU_TAG], revalidate: 15 },
)

/** The counter takeaway menu for this restaurant, or a notice when disabled/suspended/closed. */
export async function loadCounterMenu(code: string, lang: Lang): Promise<CounterPage> {
  const t = dictionaries[lang]
  const menu = await fetchCachedCounterMenu(code)
  if (menu) return { kind: 'menu', menu }

  const supabase = await createClient()
  const { data: counters, error } = await supabase.rpc('get_counter_by_qr', { p_code: code })
  if (error) throw error
  const counter = counters?.[0]
  if (counter && counter.restaurant_status !== 'active') {
    return { kind: 'notice', title: t.restaurantUnavailable(counter.restaurant_name), body: t.askStaff }
  }
  return { kind: 'notice', title: t.codeInactive, body: t.askStaff }
}

/** Guest parcel status by its tracking token; null when unknown or older than 2 days. */
export async function loadParcelSnapshot(token: string): Promise<ParcelSnapshot | null> {
  const id = parseId(token)
  if (!id) return null
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_parcel_by_token', { p_token: id })
  if (error) throw error
  return parseParcelSnapshot(data)
}
