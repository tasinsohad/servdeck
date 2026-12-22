import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { openAddCategory, PASSWORD, uniqueEmail } from './helpers'
import { logInAdmin, openRestaurant, removePlatformAdmin, seedPlatformAdmin, serviceClient, type SeededAdmin } from './admin-helpers'

test.describe.configure({ mode: 'serial', timeout: 120_000 })
test.use({ actionTimeout: 20_000 })

let owner: SeededAdmin
let support: SeededAdmin
let adminContext: BrowserContext
let admin: Page
let clientContext: BrowserContext
let client: Page
const restaurantName = `Client Kitchen ${Date.now()}`
const clientEmail = uniqueEmail('client')
let tempPassword: string

test.beforeAll(async ({ browser }) => {
  owner = await seedPlatformAdmin('owner')
  support = await seedPlatformAdmin('support')
  adminContext = await browser.newContext()
  admin = await adminContext.newPage()
  clientContext = await browser.newContext()
  client = await clientContext.newPage()
  await logInAdmin(admin, owner)
})

test.afterAll(async () => {
  await adminContext?.close()
  await clientContext?.close()
  await removePlatformAdmin(owner)
  await removePlatformAdmin(support)
})

test('an owner admin creates a restaurant and gets its login details', async () => {
  await admin.goto('/admin/restaurants')
  await admin.getByRole('link', { name: 'Create restaurant' }).click()
  const form = admin.getByRole('form', { name: 'Create restaurant' })
  await form.getByLabel('Restaurant name').fill(restaurantName)
  await form.getByLabel('Owner name').fill('Karim Client')
  await form.getByLabel('Owner email').fill(clientEmail)
  await form.getByRole('button', { name: 'Create restaurant' }).click()
  await expect(admin.getByRole('heading', { name: `${restaurantName} is ready` })).toBeVisible()
  const details = await admin.getByLabel('Login details to send').inputValue()
  expect(details).toContain(clientEmail)
  tempPassword = /Temporary password: (\S+)/.exec(details)![1]
})

test('the admin opens the account, works in it as themselves, and goes back', async () => {
  await admin.getByRole('button', { name: `Manage ${restaurantName}'s account` }).click()
  await expect(admin).toHaveURL(/\/app$/)
  const banner = admin.getByRole('complementary', { name: 'Admin access' })
  await expect(banner).toContainText(`You're inside ${restaurantName}'s account.`)
  await expect(banner).toContainText(owner.email)

  await admin.goto('/app/menu')
  const category = await openAddCategory(admin)
  await category.getByLabel(/^Name/).first().fill('Biryani')
  await category.getByRole('button', { name: 'Add category' }).click()
  await expect(category.getByRole('status')).toHaveText('Added Biryani')
  await category.getByRole('button', { name: 'Done' }).click()

  // The admin panel still works in another tab, as the admin.
  const second = await adminContext.newPage()
  await second.goto('/admin')
  await expect(second.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible()
  await second.close()

  await banner.getByRole('button', { name: 'Back to admin' }).click()
  await expect(admin.getByRole('heading', { name: restaurantName, level: 1 })).toBeVisible()
  await expect(admin.getByRole('region', { name: 'Recent admin activity' })).toContainText('Opened the restaurant’s account')
  expect((await adminContext.cookies()).filter((cookie) => cookie.name.startsWith('sd-admin-access'))).toEqual([])

  await admin.getByRole('link', { name: 'Activity', exact: true }).last().click()
  await expect(admin.getByRole('row').filter({ hasText: 'Category added' })).toContainText(`Servdeck admin · ${owner.email}`)

  // Without an opened account the staff app is closed to the admin again.
  await admin.goto('/app')
  await expect(admin).toHaveURL(/\/login/)
})

test('the client logs in with the temporary password and chooses their own', async () => {
  await client.goto('/login')
  await client.getByLabel('Email or mobile number').fill(clientEmail)
  await client.getByLabel('Password').fill(tempPassword)
  await client.getByRole('button', { name: 'Log in' }).click()
  await expect(client.getByRole('heading', { name: 'Set your password' })).toBeVisible()
  await client.getByLabel('New password', { exact: true }).fill(PASSWORD)
  await client.getByLabel(/^(Confirm|Repeat)/).fill(PASSWORD)
  await client.getByRole('button', { name: /password/i }).click()
  await expect(client.getByRole('navigation').first()).toBeVisible()
  await client.goto('/app/menu')
  await expect(client.getByText('Biryani').first()).toBeVisible()
  await expect(client.getByRole('complementary', { name: 'Admin access' })).toHaveCount(0)
})

test('leaving or logging out ends the access, never the client’s own login', async () => {
  await openRestaurant(admin, restaurantName)
  await admin.getByRole('button', { name: `Manage ${restaurantName}'s account` }).click()
  await expect(admin).toHaveURL(/\/app$/)
  // Ended elsewhere (or after 4 hours): back to the admin panel with a note, still logged in there.
  const { error } = await serviceClient().rpc('admin_end_access', { p_admin_id: owner.userId })
  expect(error).toBeNull()
  await admin.goto('/app/menu')
  await expect(admin).toHaveURL(/\/admin\/restaurants\?access=ended$/)
  await expect(admin.getByText("Your access to that restaurant's account has ended")).toBeVisible()

  await openRestaurant(admin, restaurantName)
  await admin.getByRole('button', { name: `Manage ${restaurantName}'s account` }).click()
  await expect(admin).toHaveURL(/\/app$/)
  const other = await adminContext.newPage()
  await other.goto('/admin')
  await other.getByRole('button', { name: 'Log out', exact: true }).click()
  await expect(other).toHaveURL(/\/admin\/login/)
  await other.close()
  await admin.goto('/app')
  await expect(admin).toHaveURL(/\/login/)
  await client.goto('/app/menu')
  await expect(client.getByRole('heading', { name: 'Menu', level: 1 })).toBeVisible()
})

test('a support admin can do neither', async ({ page }) => {
  await logInAdmin(page, support)
  await page.goto(`/admin/restaurants?q=${encodeURIComponent(restaurantName)}`)
  await expect(page.getByRole('link', { name: restaurantName, exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Create restaurant' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Manage / })).toHaveCount(0)
  await page.goto('/admin/restaurants/new')
  await expect(page).toHaveURL(/\/admin$/)
})
