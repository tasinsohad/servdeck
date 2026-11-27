import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  adminListSchema,
  overviewSchema,
  platformSettingsSchema,
  restaurantDetailSchema,
  type AdminEntry,
  type Overview,
  type PlatformSettings,
  type RestaurantDetail,
} from "./schemas";

// Admin screens read with the service role, one RPC each, only after requireAdmin() has passed.
// A failed read throws: the admin error boundary shows "Something went wrong".

export async function loadOverview(): Promise<Overview> {
  const { data, error } = await createAdminClient().rpc("admin_overview");
  if (error) throw error;
  return overviewSchema.parse(data);
}

export async function loadRestaurantDetail(
  restaurantId: string,
): Promise<RestaurantDetail | null> {
  const { data, error } = await createAdminClient().rpc(
    "admin_restaurant_detail",
    { p_restaurant_id: restaurantId },
  );
  if (error) throw error;
  return data === null ? null : restaurantDetailSchema.parse(data);
}

export async function loadAdmins(): Promise<AdminEntry[]> {
  const { data, error } = await createAdminClient().rpc("admin_list_admins");
  if (error) throw error;
  return adminListSchema.parse(data);
}

export async function loadPlatformSettings(): Promise<PlatformSettings> {
  const { data, error } = await createAdminClient().rpc("admin_get_settings");
  if (error) throw error;
  return platformSettingsSchema.parse(data);
}
