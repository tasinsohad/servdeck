import { cache } from 'react'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { isAdminAccessCookie } from '@/lib/supabase/access-cookie'
import { makeRestaurantSlug } from '@/lib/slug'
import { signUpSchema } from '@/lib/validation'
import { isLang, type Lang } from '@/lib/i18n'
import { banglaEnabled } from '@/lib/languages'
import { effectiveStaffLang } from '@/lib/i18n/staff'
import { computeEffectiveShift, type ShiftSource } from '@/lib/staff/shift'
import type { Database } from '@/lib/supabase/database.types'

export type StaffRole = Database['public']['Enums']['staff_role']
export type RestaurantStatus = Database['public']['Enums']['restaurant_status']
export type SubscriptionKind = Database['public']['Enums']['subscription_kind']

export type CurrentStaff = {
  userId: string
  email: string
  staffId: string
  name: string
  role: StaffRole
  restaurantId: string
  restaurantName: string
  restaurantLogoPath: string | null
  defaultWaitMinutes: number
  /** active, suspended or closed. Only active restaurants get past requireStaff(). */
  restaurantStatus: RestaurantStatus
  subscriptionEndsOn: string | null
  subscriptionKind: SubscriptionKind | null
  mustChangePassword: boolean
  onShift: boolean
  shiftSource: ShiftSource
  shiftStart: string | null
  shiftEnd: string | null
  defaultShiftStart: string | null
  defaultShiftEnd: string | null
  effectiveShiftStart: string | null
  effectiveShiftEnd: string | null
  usesDefaultShift: boolean
  shiftOverrideUntil: string | null
  /** The language for this person's screens: their own choice, else the restaurant default. */
  lang: Lang
  /** Their own choice; null = the restaurant default. */
  personalLang: Lang | null
  /** The restaurant default for staff screens. */
  restaurantLang: Lang
  /** Set when this is a Servdeck owner admin inside the restaurant's account (src/lib/admin/access.ts), not the owner. */
  adminAccess: AdminAccess | null
}

export type AdminAccess = { adminEmail: string; expiresAt: string }

const sessionStateSchema = z.object({
  alive: z.boolean(),
  adminEmail: z.string().nullable(),
  accessExpiresAt: z.string().nullable(),
})

type Client = Awaited<ReturnType<typeof createClient>>

async function loadStaffRow(supabase: Client, userId: string) {
  const { data, error } = await supabase
    .from('staff')
    .select(
      'id, name, role, active, must_change_password, on_shift, shift_start, shift_end, shift_override, shift_override_until, lang, restaurant_id, restaurants(name, logo_path, status, default_wait_minutes, staff_lang, subscription_ends_on, subscription_kind, default_shift_start, default_shift_end)',
    )
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  return data
}

type ResolvedStaff = { staff: CurrentStaff | null; hasLiveSession: boolean }

const resolveStaff = cache(async (): Promise<ResolvedStaff> => {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const claims = data?.claims
  if (!claims?.sub) return { staff: null, hasLiveSession: false }

  const sessionId = typeof claims.session_id === 'string' ? claims.session_id : null
  if (!sessionId) return { staff: null, hasLiveSession: false }

  const userId = claims.sub
  const email = typeof claims.email === 'string' ? claims.email : ''

  // Verify the session was not revoked (sign-out / password reset / ended admin access) while loading the staff row.
  const [loadedRow, stateResult] = await Promise.all([
    loadStaffRow(supabase, userId),
    createAdminClient().rpc('staff_session_state', { p_session_id: sessionId }),
  ])
  if (stateResult.error) throw stateResult.error
  const session = sessionStateSchema.parse(stateResult.data)
  if (!session.alive) return { staff: null, hasLiveSession: false }
  const adminAccess =
    session.adminEmail && session.accessExpiresAt
      ? { adminEmail: session.adminEmail, expiresAt: session.accessExpiresAt }
      : null

  let row = loadedRow

  // A manager who signed up with email confirmation on has no restaurant yet:
  // finish creating it on their first authenticated visit.
  if (!row) {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return { staff: null, hasLiveSession: false }
    const pending = signUpSchema.pick({ restaurantName: true, managerName: true }).safeParse({
      restaurantName: user.user_metadata?.restaurant_name,
      managerName: user.user_metadata?.full_name,
    })
    if (!pending.success) return { staff: null, hasLiveSession: true }
    const { error } = await supabase.rpc('create_restaurant_with_manager', {
      p_restaurant_name: pending.data.restaurantName,
      p_slug: makeRestaurantSlug(pending.data.restaurantName),
      p_manager_name: pending.data.managerName,
    })
    if (error) {
      console.error('create_restaurant_with_manager failed', error.code, error.message)
      return { staff: null, hasLiveSession: true }
    }
    row = await loadStaffRow(supabase, userId)
    if (!row) return { staff: null, hasLiveSession: true }
  }

  if (!row.active) return { staff: null, hasLiveSession: true }

  // Without Bangla on offer (languages.ts) every staff screen is English, whatever was saved earlier.
  const bangla = banglaEnabled()
  const personalLang: Lang | null = bangla && isLang(row.lang) ? row.lang : null
  const restaurantStaffLang = row.restaurants?.staff_lang
  const restaurantLang: Lang = bangla && isLang(restaurantStaffLang) ? restaurantStaffLang : 'en'
  const shiftState = computeEffectiveShift({
    active: row.active,
    role: row.role,
    onShift: row.on_shift,
    shiftStart: row.shift_start ?? null,
    shiftEnd: row.shift_end ?? null,
    defaultShiftStart: row.restaurants?.default_shift_start ?? null,
    defaultShiftEnd: row.restaurants?.default_shift_end ?? null,
    shiftOverride: row.shift_override ?? null,
    shiftOverrideUntil: row.shift_override_until ?? null,
  })

  return {
    hasLiveSession: true,
    staff: {
      userId,
      email,
      staffId: row.id,
      name: row.name,
      role: row.role,
      restaurantId: row.restaurant_id,
      restaurantName: row.restaurants?.name ?? '',
      restaurantLogoPath: row.restaurants?.logo_path ?? null,
      defaultWaitMinutes: row.restaurants?.default_wait_minutes ?? 15,
      // The restaurant row is readable by its active members whatever its status (is_member_of); if it is somehow
      // missing, treat the restaurant as not active rather than letting the user in.
      restaurantStatus: row.restaurants?.status ?? 'suspended',
      subscriptionEndsOn: row.restaurants?.subscription_ends_on ?? null,
      subscriptionKind: row.restaurants?.subscription_kind ?? null,
      // The owner still chooses their own password later; an admin helping them is not asked to.
      mustChangePassword: row.must_change_password && !adminAccess,
      onShift: row.role === 'waiter' ? shiftState.onShift : row.on_shift,
      shiftSource: shiftState.source,
      shiftStart: row.shift_start ?? null,
      shiftEnd: row.shift_end ?? null,
      defaultShiftStart: row.restaurants?.default_shift_start ?? null,
      defaultShiftEnd: row.restaurants?.default_shift_end ?? null,
      effectiveShiftStart: shiftState.effectiveStart,
      effectiveShiftEnd: shiftState.effectiveEnd,
      usesDefaultShift: shiftState.usesDefault,
      shiftOverrideUntil: row.shift_override_until ?? null,
      personalLang,
      restaurantLang,
      lang: effectiveStaffLang(personalLang, restaurantLang),
      adminAccess,
    },
  }
})

export const getCurrentStaff = cache(async (): Promise<CurrentStaff | null> => {
  return (await resolveStaff()).staff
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
  const { staff, hasLiveSession } = await resolveStaff()
  if (!staff) {
    // An admin's access to this account ended or expired: back to the admin panel, not to the restaurant's login.
    if ((await cookies()).getAll().some((cookie) => isAdminAccessCookie(cookie.name))) redirect('/admin/access-ended')
    redirect(hasLiveSession ? '/login?error=no-access' : '/login')
  }
  // A suspended or closed restaurant: nothing in the staff app opens (the database refuses its staff anyway).
  if (staff.restaurantStatus !== 'active') redirect('/suspended')
  // Every other page and server action stays closed until the temporary password is replaced.
  if (staff.mustChangePassword && !options.allowMustChangePassword) redirect('/app')
  if (roles && !roles.includes(staff.role)) redirect('/app')
  return staff
}
