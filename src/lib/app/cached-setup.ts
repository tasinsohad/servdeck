import 'server-only'
import { unstable_cache } from 'next/cache'
import { STAFF_MENU_TAG, STAFF_SETTINGS_TAG, STAFF_TABLES_TAG, STAFF_TEAM_TAG } from '@/lib/cache'
import { counterQr, tableQr } from '@/lib/site-server'
import { createAdminClient } from '@/lib/supabase/admin'
import { sortByLabel } from '@/lib/tables'

/**
 * Cached setup & menu loaders for authenticated staff routes.
 * Callers MUST authorize via requireStaff(...) and pass the verified staff.restaurantId before invoking these.
 */
export const loadCachedStaffMenu = unstable_cache(
  async (restaurantId: string) => {
    const admin = createAdminClient()
    const [categories, dishes, groups] = await Promise.all([
      admin
        .from('menu_categories')
        .select('id, name_en, name_bn')
        .eq('restaurant_id', restaurantId)
        .order('sort')
        .order('created_at')
        .order('id'),
      admin
        .from('menu_items')
        .select('id, category_id, name_en, description_en, photo_path, price, available')
        .eq('restaurant_id', restaurantId)
        .order('sort')
        .order('created_at')
        .order('id'),
      admin
        .from('option_groups')
        .select('id, item_id, name_en, min_select, max_select, options(name_en, price_delta, sort)')
        .eq('restaurant_id', restaurantId)
        .order('sort')
        .order('created_at')
        .order('sort', { referencedTable: 'options' }),
    ])
    if (categories.error) throw categories.error
    if (dishes.error) throw dishes.error
    if (groups.error) throw groups.error
    return { categories: categories.data, dishes: dishes.data, groups: groups.data }
  },
  ['staff-menu'],
  { tags: [STAFF_MENU_TAG], revalidate: 60 },
)

export const loadCachedKitchenDishes = unstable_cache(
  async (restaurantId: string) => {
    const admin = createAdminClient()
    const { data, error } = await admin
      .from('menu_items')
      .select('id, name_en, available')
      .eq('restaurant_id', restaurantId)
      .order('name_en')
      .order('id')
    if (error) throw error
    return data
  },
  ['kitchen-dishes'],
  { tags: [STAFF_MENU_TAG], revalidate: 60 },
)

export const loadCachedTablesWithQr = unstable_cache(
  async (restaurantId: string, base: string) => {
    const admin = createAdminClient()
    const { data, error } = await admin
      .from('tables')
      .select('id, label, qr_code, active')
      .eq('restaurant_id', restaurantId)
    if (error) throw error
    return Promise.all(sortByLabel(data).map(async (table) => ({ ...table, qr: await tableQr(table.qr_code, base) })))
  },
  ['staff-tables'],
  { tags: [STAFF_TABLES_TAG], revalidate: 60 },
)

export const loadCachedCounterQr = unstable_cache(
  async (restaurantId: string, base: string) => {
    const admin = createAdminClient()
    const { data, error } = await admin.from('restaurants').select('takeaway_qr_code').eq('id', restaurantId).single()
    if (error) throw error
    return { code: data.takeaway_qr_code, ...(await counterQr(data.takeaway_qr_code, base)) }
  },
  ['staff-counter-qr'],
  { tags: [STAFF_TABLES_TAG], revalidate: 60 },
)

export const loadCachedStaffTeam = unstable_cache(
  async (restaurantId: string) => {
    const admin = createAdminClient()
    const [teamResult, push] = await Promise.all([
      admin
        .from('staff')
        .select('id, name, role, phone, active, must_change_password, is_owner, on_shift')
        .eq('restaurant_id', restaurantId)
        .order('created_at'),
      // Never select endpoint/keys; only count how many devices each staff member registered.
      admin.from('push_subscriptions').select('staff_id').eq('restaurant_id', restaurantId),
    ])
    if (teamResult.error) throw teamResult.error
    if (push.error) throw push.error
    return { team: teamResult.data, pushStaffIds: push.data.map((row) => row.staff_id) }
  },
  ['staff-team'],
  { tags: [STAFF_TEAM_TAG], revalidate: 60 },
)

export const loadCachedRestaurantSettings = unstable_cache(
  async (restaurantId: string) => {
    const admin = createAdminClient()
    const { data, error } = await admin
      .from('restaurants')
      .select(
        'name, logo_path, default_wait_minutes, confirm_first_order, ordering_paused, ordering_locked, staff_lang, vat_enabled, vat_rate_bp, vat_inclusive, service_enabled, service_rate_bp, bill_address, bill_phone, bill_bin, bill_footer',
      )
      .eq('id', restaurantId)
      .single()
    if (error) throw error
    return data
  },
  ['staff-settings'],
  { tags: [STAFF_SETTINGS_TAG], revalidate: 60 },
)
