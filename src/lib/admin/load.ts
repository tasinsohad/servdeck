import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { auditRpcArgs, AUDIT_PAGE_SIZE, restaurantRpcArgs, RESTAURANTS_PAGE_SIZE, type AuditQuery, type RestaurantQuery } from './query'
import {
  adminListSchema,
  auditPageSchema,
  restaurantListSchema,
  overviewSchema,
  platformSettingsSchema,
  restaurantDetailSchema,
  type AdminEntry,
  type AuditPage,
  type Overview,
  type PlatformSettings,
  type RestaurantList,
  type RestaurantDetail,
} from './schemas'
import {
  adminPlansSchema,
  compareListSchema,
  restaurantStatsSchema,
  restaurantSubscriptionSchema,
  type AdminPlans,
  type CompareRow,
  type RestaurantStats,
  type RestaurantSubscription,
} from './subscription-schemas'

// Admin screens read with the service role, one RPC each, only after requireAdmin() has passed.
// A failed read throws: the admin error boundary shows "Something went wrong".

export async function loadOverview(): Promise<Overview> {
  const { data, error } = await createAdminClient().rpc('admin_overview')
  if (error) throw error
  return overviewSchema.parse(data)
}

export async function loadRestaurantDetail(restaurantId: string): Promise<RestaurantDetail | null> {
  const { data, error } = await createAdminClient().rpc('admin_restaurant_detail', { p_restaurant_id: restaurantId })
  if (error) throw error
  return data === null ? null : restaurantDetailSchema.parse(data)
}

export async function loadAdmins(): Promise<AdminEntry[]> {
  const { data, error } = await createAdminClient().rpc('admin_list_admins')
  if (error) throw error
  return adminListSchema.parse(data)
}

export async function loadPlatformSettings(): Promise<PlatformSettings> {
  const { data, error } = await createAdminClient().rpc('admin_get_settings')
  if (error) throw error
  return platformSettingsSchema.parse(data)
}

export async function loadRestaurants(query: RestaurantQuery, pageSize: number = RESTAURANTS_PAGE_SIZE): Promise<RestaurantList> {
  const { data, error } = await createAdminClient().rpc('admin_list_restaurants', restaurantRpcArgs(query, pageSize))
  if (error) throw error
  return restaurantListSchema.parse(data)
}

export async function loadAuditEntries(query: AuditQuery, pageSize: number = AUDIT_PAGE_SIZE): Promise<AuditPage> {
  const { data, error } = await createAdminClient().rpc('admin_audit_entries', auditRpcArgs(query, pageSize))
  if (error) throw error
  return auditPageSchema.parse(data)
}

export async function loadAdminPlans(): Promise<AdminPlans> {
  const { data, error } = await createAdminClient().rpc('admin_get_plans')
  if (error) throw error
  return adminPlansSchema.parse(data)
}

export async function loadRestaurantSubscription(restaurantId: string): Promise<RestaurantSubscription | null> {
  const { data, error } = await createAdminClient().rpc('admin_restaurant_subscription', {
    p_restaurant_id: restaurantId,
  })
  if (error) throw error
  return data === null ? null : restaurantSubscriptionSchema.parse(data)
}

export async function loadRestaurantStats(
  restaurantId: string,
  from: string,
  to: string,
): Promise<RestaurantStats | null> {
  const { data, error } = await createAdminClient().rpc('admin_restaurant_stats', {
    p_restaurant_id: restaurantId,
    p_from: from,
    p_to: to,
  })
  if (error) throw error
  return data === null ? null : restaurantStatsSchema.parse(data)
}

export async function loadCompareRestaurants(from: string, to: string): Promise<CompareRow[]> {
  const { data, error } = await createAdminClient().rpc('admin_compare_restaurants', {
    p_from: from,
    p_to: to,
  })
  if (error) throw error
  return compareListSchema.parse(data)
}
