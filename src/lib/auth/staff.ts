import { cache } from 'react'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { makeRestaurantSlug } from '@/lib/slug'
import { signUpSchema } from '@/lib/validation'
import type { Database } from '@/lib/supabase/database.types'

export type StaffRole = Database['public']['Enums']['staff_role']
export type RestaurantStatus = Database['public']['Enums']['restaurant_status']

export type CurrentStaff = {
  userId: string
  email: string
  staffId: string
  name: string
  role: StaffRole
  restaurantId: string
  restaurantName: string
  restaurantLogoPath: string | null
  /** active, suspended or closed. Only active restaurants get past requireStaff(). */
  restaurantStatus: RestaurantStatus
  mustChangePassword: boolean
  onShift: boolean
}

type Client = Awaited<ReturnType<typeof createClient>>

async function loadStaffRow(supabase: Client, userId: string) {
  const { data, error } = await supabase
    .from('staff')
    .select(
      'id, name, role, active, must_change_password, on_shift, restaurant_id, restaurants(name, logo_path, status)',
    )
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  return data
}

export const getCurrentStaff = cache(async (): Promise<CurrentStaff | null> => {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  let row = await loadStaffRow(supabase, user.id)

  // A manager who signed up with email confirmation on has no restaurant yet:
  // finish creating it on their first authenticated visit.
  if (!row) {
    const pending = signUpSchema.pick({ restaurantName: true, managerName: true }).safeParse({
      restaurantName: user.user_metadata?.restaurant_name,
      managerName: user.user_metadata?.full_name,
    })
    if (!pending.success) return null
    const { error } = await supabase.rpc('create_restaurant_with_manager', {
      p_restaurant_name: pending.data.restaurantName,
      p_slug: makeRestaurantSlug(pending.data.restaurantName),
      p_manager_name: pending.data.managerName,
    })
    if (error) {
      console.error('create_restaurant_with_manager failed', error.code, error.message)
      return null
    }
    row = await loadStaffRow(supabase, user.id)
    if (!row) return null
  }

  if (!row.active) return null

  return {
    userId: user.id,
    email: user.email ?? '',
    staffId: row.id,
    name: row.name,
    role: row.role,
    restaurantId: row.restaurant_id,
    restaurantName: row.restaurants?.name ?? '',
    restaurantLogoPath: row.restaurants?.logo_path ?? null,
    // The restaurant row is readable by its active members whatever its status (is_member_of); if it is somehow
    // missing, treat the restaurant as not active rather than letting the user in.
    restaurantStatus: row.restaurants?.status ?? 'suspended',
    mustChangePassword: row.must_change_password,
    onShift: row.on_shift,
  }
})

export type RequireStaffOptions = {
  /**
   * Let an account that still has to replace its temporary password through. Only the staff
   * layout (which then shows nothing but the "Set your password" screen) and the /app home page
   * pass this, so the redirect below always lands on that screen and cannot loop.
   */
  allowMustChangePassword?: boolean
}

export async function requireStaff(roles?: StaffRole[], options: RequireStaffOptions = {}): Promise<CurrentStaff> {
  const staff = await getCurrentStaff()
  if (!staff) {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    redirect(user ? '/login?error=no-access' : '/login')
  }
  // A suspended or closed restaurant: nothing in the staff app opens (the database refuses its staff anyway).
  if (staff.restaurantStatus !== 'active') redirect('/suspended')
  // Every other page and server action stays closed until the temporary password is replaced.
  if (staff.mustChangePassword && !options.allowMustChangePassword) redirect('/app')
  if (roles && !roles.includes(staff.role)) redirect('/app')
  return staff
}
