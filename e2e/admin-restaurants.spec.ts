import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { addFirstTable, createStaff, logIn, openStaffSession, signUpManager } from './helpers'
import { logInAndEnrol, openRestaurant, removePlatformAdmin, seedPlatformAdmin, type SeededAdmin } from './admin-helpers'

test.describe.configure({ mode: 'serial', timeout: 120_000 })

let owner: SeededAdmin
let support: SeededAdmin
let restaurantName: string
let tablePath: string
let manager: Page
let waiter: { context: BrowserContext; page: Page }
let adminContext: BrowserContext
let admin: Page

test.beforeAll(async ({ browser }) => {
  owner = await seedPlatformAdmin('owner')
  support = await seedPlatformAdmin('support')
  restaurantName = `Admin Control Cafe ${Date.now()}`
  manager = await browser.newPage()
  await signUpManager(manager, restaurantName)
  tablePath = await addFirstTable(manager)
  waiter = await openStaffSession(browser, manager, 'Wahid Waiter', 'waiter')
  adminContext = await browser.newContext()
  admin = await adminContext.newPage()
  await logInAndEnrol(admin, owner)
})

test.afterAll(async () => {
  await waiter?.context.close()
  await adminContext?.close()
  await manager?.close()
  await removePlatformAdmin(owner)
  await removePlatformAdmin(support)
})

test('suspending a restaurant locks out its staff and customers until it is reactivated', async ({ page: customer }) => {
  await openRestaurant(admin, restaurantName)
  const suspend = admin.getByRole('form', { name: 'Suspend restaurant' })
  await suspend.getByLabel('Reason').fill('Payment overdue (e2e)')
  admin.once('dialog', (dialog) => dialog.accept())
  await suspend.getByRole('button', { name: 'Suspend restaurant' }).click()
  await expect(admin.getByTestId('restaurant-status')).toHaveText('Suspended')

  await waiter.page.goto('/app/live')
  await expect(waiter.page).toHaveURL(/\/suspended$/)
  await expect(waiter.page.getByRole('heading', { name: 'This restaurant is suspended' })).toBeVisible()
  await customer.goto(tablePath)
  await expect(customer.getByRole('heading', { name: `${restaurantName} is temporarily unavailable` })).toBeVisible()

  const reactivate = admin.getByRole('form', { name: 'Reactivate restaurant' })
  await reactivate.getByLabel('Reason').fill('Paid today (e2e)')
  await reactivate.getByRole('button', { name: 'Reactivate restaurant' }).click()
  await expect(admin.getByTestId('restaurant-status')).toHaveText('Active')

  await waiter.page.goto('/app/live')
  await expect(waiter.page.getByRole('heading', { name: 'Live tables', level: 1 })).toBeVisible()
  await customer.goto(tablePath)
  await expect(customer.getByRole('heading', { name: restaurantName, level: 1 })).toBeVisible()
})

test('plan limits stop the manager at the cap with a clear message', async () => {
  await openRestaurant(admin, restaurantName)
  const limits = admin.getByRole('form', { name: 'Save plan and limits' })
  await limits.getByLabel('Max tables').fill('1')
  await limits.getByLabel('Reason').fill('Trial account (e2e)')
  await limits.getByRole('button', { name: 'Save plan and limits' }).click()
  await expect(limits.getByRole('status')).toHaveText('Plan and limits saved.')

  await manager.goto('/app/tables')
  const add = manager.locator('form').filter({ has: manager.getByLabel('Number of tables to add') })
  await add.getByLabel('Number of tables to add').fill('1')
  await add.getByRole('button', { name: 'Add tables' }).click()
  await expect(add.getByRole('alert')).toHaveText(
    'Your plan allows 1 active table. Turn off a table you no longer use, or contact Servdeck support for more.',
  )
})

test('an owner admin resets a staff password, deactivates the account and releases its number', async ({ browser }) => {
  const { mobile } = await createStaff(manager, 'Rina Releasable', 'waiter')
  await openRestaurant(admin, restaurantName)
  const row = admin.getByRole('row').filter({ hasText: 'Rina Releasable' })
  await row.getByText('Manage Rina Releasable').click()

  const reset = admin.getByRole('form', { name: 'Reset password: Rina Releasable' })
  await reset.getByLabel('Reason').fill('Forgot it (e2e)')
  admin.once('dialog', (dialog) => dialog.accept())
  await reset.getByRole('button', { name: 'Reset password: Rina Releasable' }).click()
  const temp = await reset.getByLabel('Temporary password', { exact: true }).inputValue()
  expect(temp).toMatch(/^[A-Za-z0-9]{10}$/)
  const context = await browser.newContext()
  const page = await context.newPage()
  await logIn(page, mobile, temp)
  await expect(page.getByLabel('New password', { exact: true })).toBeVisible()
  await context.close()

  const deactivate = admin.getByRole('form', { name: 'Deactivate: Rina Releasable' })
  await deactivate.getByLabel('Reason').fill('Left the restaurant (e2e)')
  admin.once('dialog', (dialog) => dialog.accept())
  await deactivate.getByRole('button', { name: 'Deactivate: Rina Releasable' }).click()
  await expect(row.getByText('Deactivated', { exact: true })).toBeVisible()

  const release = admin.getByRole('form', { name: 'Release number: Rina Releasable' })
  if (!(await release.isVisible())) await row.getByText('Manage Rina Releasable').click()
  await release.getByLabel('Reason').fill('Number moving (e2e)')
  admin.once('dialog', (dialog) => dialog.accept())
  await release.getByRole('button', { name: 'Release number: Rina Releasable' }).click()
  await expect(admin.getByRole('row').filter({ hasText: 'Rina Releasable' })).toHaveCount(0)
})

test('a support admin can read and export, but not change the account', async ({ browser, request }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await logInAndEnrol(page, support)
  await openRestaurant(page, restaurantName)
  await expect(page.getByRole('form', { name: 'Suspend restaurant' })).toHaveCount(0)
  await expect(page.getByRole('form', { name: 'Save plan and limits' })).toHaveCount(0)
  await expect(page.getByText('Only owner admins can suspend, close, delete, edit or change limits.', { exact: false })).toBeVisible()
  await expect(page.getByRole('form', { name: 'Add note' })).toBeVisible()

  const csv = await page.request.get(`/admin/restaurants/export?q=${encodeURIComponent(restaurantName)}`)
  expect(csv.status()).toBe(200)
  expect(csv.headers()['content-type']).toContain('text/csv')
  expect(await csv.text()).toContain(restaurantName)
  expect((await request.get('/admin/restaurants/export')).status()).toBe(404)
  await context.close()
})
