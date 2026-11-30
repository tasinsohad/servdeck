import { createClient } from '@supabase/supabase-js'
import pg from 'pg'
import { expect, type Page } from '@playwright/test'
import { PASSWORD, uniqueEmail } from './helpers'
import { totp } from './totp'

// Admin specs seed platform admins with the service role (admins are never created in the UI) and enrol a real
// authenticator factor through the UI. Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY from .env.local;
// never prints them.
try {
  process.loadEnvFile('.env.local')
} catch {
  // the variables must then come from the environment
}

export function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SECRET_KEY
  if (!url || !key) throw new Error('admin e2e tests need NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local')
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })
}

export type SeededAdmin = { userId: string; email: string; password: string; role: 'owner' | 'support'; secret?: string }

export async function seedPlatformAdmin(role: 'owner' | 'support'): Promise<SeededAdmin> {
  const db = serviceClient()
  const email = uniqueEmail(`admin-${role}`)
  const { data, error } = await db.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true })
  if (error) throw error
  const { error: rowError } = await db.from('platform_admins').insert({ user_id: data.user.id, role })
  if (rowError) throw rowError
  return { userId: data.user.id, email, password: PASSWORD, role }
}

/** Deletes the login; its platform_admins row goes with it. Audit entries stay (they have no foreign keys). */
export async function removePlatformAdmin(admin: SeededAdmin | undefined) {
  if (!admin) return
  const { error } = await serviceClient().auth.admin.deleteUser(admin.userId)
  if (error) console.error('removePlatformAdmin failed', error.code)
}

/** Reopens sign-ups and turns the banner off (runs in afterAll of settings specs). */
export async function restorePlatformSettings(owner: SeededAdmin) {
  const { error } = await serviceClient().rpc('admin_update_settings', {
    p_admin_id: owner.userId,
    p_signups_open: true,
    p_banner_enabled: false,
    p_banner_text_en: '',
    p_reason: 'e2e cleanup',
  })
  if (error) throw error
}

const usedStep = new Map<string, number>()

/** A code from a 30-second step this secret has not used yet (a code is not accepted twice). */
export async function freshCode(secret: string): Promise<string> {
  for (;;) {
    const step = Math.floor(Date.now() / 30_000)
    if (usedStep.get(secret) !== step) {
      usedStep.set(secret, step)
      return totp(secret)
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000))
  }
}

export async function submitAdminLogin(page: Page, admin: { email: string; password: string }) {
  await page.goto('/admin/login')
  const form = page.getByRole('form', { name: 'Admin login' })
  await form.getByLabel('Email').fill(admin.email)
  await form.getByLabel('Password').fill(admin.password)
  await form.getByRole('button', { name: 'Log in' }).click()
}

/**
 * Login with ADMIN_REQUIRE_2FA off (the dev default): the password alone opens the overview. (With it on, the same
 * specs would first meet /admin/enroll; these specs do not cover that mode.)
 */
export async function logInAdmin(page: Page, admin: SeededAdmin) {
  await submitAdminLogin(page, admin)
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible()
}

/** Opts in to two-step login through the optional header link. Returns (and remembers) the setup key. */
export async function enrolFromHeader(page: Page, admin: SeededAdmin): Promise<string> {
  await page.getByRole('banner').getByRole('link', { name: 'Set up two-step login' }).click()
  await expect(page).toHaveURL(/\/admin\/enroll$/)
  await page.getByRole('button', { name: 'Set up authenticator' }).click()
  const secret = (await page.getByLabel('Setup key').inputValue()).replace(/\s+/g, '')
  const form = page.getByRole('form', { name: 'Confirm authenticator' })
  await form.getByLabel('6-digit code').fill(await freshCode(secret))
  await form.getByRole('button', { name: 'Turn on two-step login' }).click()
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible()
  admin.secret = secret
  return secret
}

/** A later login: password, then a fresh code from the enrolled authenticator. */
export async function logInWithCode(page: Page, admin: SeededAdmin) {
  if (!admin.secret) throw new Error('enrol this admin first')
  await submitAdminLogin(page, admin)
  await expect(page).toHaveURL(/\/admin\/login\/verify$/)
  const form = page.getByRole('form', { name: 'Authenticator code' })
  await form.getByLabel('6-digit code').fill(await freshCode(admin.secret))
  await form.getByRole('button', { name: 'Verify' }).click()
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible()
}

/** Finds a restaurant by name on the Restaurants list and opens its detail page (Task 9 onwards). */
export async function openRestaurant(page: Page, name: string) {
  await page.goto(`/admin/restaurants?q=${encodeURIComponent(name)}`)
  await page.getByRole('link', { name, exact: true }).click()
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
}

/**
 * Clears what a crashed run left behind (runs before the suite): test admins `admin-*@example.com` older than an
 * hour (newer ones may belong to a run in progress) and, if sign-ups are closed or the banner is on and nobody
 * changed settings for 30 minutes, the default platform settings. Never touches any other account.
 */
export async function cleanupAdminLeftovers() {
  const db = serviceClient()
  const hourAgo = Date.now() - 60 * 60 * 1000
  for (let page = 1; page < 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 })
    if (error) throw error
    for (const user of data.users) {
      const email = user.email ?? ''
      if (!/^admin-[a-z-]+-\d+-[a-z0-9]+@example\.com$/.test(email) || Date.parse(user.created_at) > hourAgo) continue
      const { error: deleteError } = await db.auth.admin.deleteUser(user.id)
      if (deleteError) console.error('cleanup: deleting a leftover test admin failed', deleteError.code)
    }
    if (data.users.length < 200) break
  }
  const { data: settings, error } = await db.rpc('admin_get_settings')
  if (error) throw error
  const current = settings as { signupsOpen: boolean; bannerEnabled: boolean; updatedAt: string }
  if ((current.signupsOpen && !current.bannerEnabled) || Date.parse(current.updatedAt) > Date.now() - 30 * 60 * 1000) return
  const helper = await seedPlatformAdmin('owner')
  try {
    await restorePlatformSettings(helper)
  } finally {
    await removePlatformAdmin(helper)
  }
}

export type AiSettingsSnapshot = {
  enabled: boolean
  provider: string
  model: string | null
  baseUrl: string | null
  keySaved: boolean
}

/** The platform AI settings as admin_get_settings() returns them (never the key). */
export async function readAiSettings(): Promise<AiSettingsSnapshot> {
  const { data, error } = await serviceClient().rpc('admin_get_settings')
  if (error) throw error
  return (data as { ai: AiSettingsSnapshot }).ai
}

/**
 * Puts the AI switch, provider, model and base URL back (the switch is global on the shared dev database, so AI specs
 * always leave it as they found it, normally off). Never touches a saved key.
 */
export async function setAiSettings(
  owner: SeededAdmin,
  settings: Pick<AiSettingsSnapshot, 'enabled' | 'provider' | 'model' | 'baseUrl'>,
) {
  const { error } = await serviceClient().rpc('admin_set_ai_settings', {
    p_admin_id: owner.userId,
    p_enabled: settings.enabled,
    p_provider: settings.provider,
    p_model: settings.model ?? '',
    p_base_url: settings.baseUrl ?? '',
    p_reason: 'e2e cleanup',
  })
  if (error) throw error
}

/** Removes the saved AI key (only for keys an AI spec saved itself). */
export async function clearAiKey(owner: SeededAdmin) {
  const { error } = await serviceClient().rpc('admin_clear_ai_key', { p_admin_id: owner.userId, p_reason: 'e2e cleanup' })
  if (error) throw error
}

/** Part 8 e2e: moves a test restaurant's latest subscription period end date via postgres (table has no API grants). */
export async function setSubscriptionEndsOn(restaurantName: string, endsOn: string) {
  const dbUrl = process.env.SUPABASE_DB_URL
  if (!dbUrl) throw new Error('setSubscriptionEndsOn requires SUPABASE_DB_URL in .env.local')
  const { data: rows, error: findError } = await serviceClient().from('restaurants').select('id').eq('name', restaurantName)
  if (findError) throw findError
  if (rows.length !== 1) throw new Error(`expected one restaurant named ${restaurantName}, found ${rows.length}`)
  const client = new pg.Client({ connectionString: dbUrl })
  await client.connect()
  try {
    await client.query(
      'update public.subscription_periods set starts_on = least(starts_on, $2::date), ends_on = $2::date where restaurant_id = $1',
      [rows[0].id, endsOn],
    )
  } finally {
    await client.end()
  }
}

/** Plan 5 e2e: sets a test restaurant's AI-import switch (and monthly limit) directly, as an admin would. */
export async function setRestaurantAiImport(restaurantName: string, settings: { enabled: boolean; perMonth?: number }) {
  const update: { ai_import_enabled: boolean; ai_imports_per_month?: number } = { ai_import_enabled: settings.enabled }
  if (settings.perMonth !== undefined) update.ai_imports_per_month = settings.perMonth
  const { data, error } = await serviceClient().from('restaurants').update(update).eq('name', restaurantName).select('id')
  if (error) throw error
  if (data.length !== 1) throw new Error(`expected one restaurant named ${restaurantName}, found ${data.length}`)
}

/**
 * Plan 5 e2e: turns Servdeck's platform-wide AI import switch on or off, keeping the provider, model and base URL
 * (never a key). The switch is global on the shared dev database and defaults to off: specs that turn it on put it
 * back off in afterAll. Goes through admin_set_ai_settings with a throwaway owner admin (the table has no grants).
 */
export async function setPlatformAiImport(enabled: boolean) {
  const db = serviceClient()
  const { data, error } = await db.rpc('admin_get_settings')
  if (error) throw error
  const ai = (data as { ai: { provider: string; model: string | null; baseUrl: string | null } }).ai
  const helper = await seedPlatformAdmin('owner')
  try {
    const { error: setError } = await db.rpc('admin_set_ai_settings', {
      p_admin_id: helper.userId,
      p_enabled: enabled,
      p_provider: ai.provider,
      p_model: ai.model ?? '',
      p_base_url: ai.baseUrl ?? '',
      p_reason: enabled ? 'e2e: menu import on' : 'e2e: menu import off',
    })
    if (setError) throw setError
  } finally {
    await removePlatformAdmin(helper)
  }
}
