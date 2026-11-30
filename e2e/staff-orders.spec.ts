import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { openLiveScreen, openStaffSession, orderDishes, setUpOrderingRestaurant } from './helpers'

test.describe.configure({ mode: 'serial' })

let managerContext: BrowserContext
let manager: Page
let waiterContext: BrowserContext
let waiter: Page
let kitchenContext: BrowserContext
let kitchen: Page
let tables: string[]

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  tables = await setUpOrderingRestaurant(manager, 'Staff Order Bistro', 2)
  ;({ context: waiterContext, page: waiter } = await openStaffSession(browser, manager, 'Wasim Waiter', 'waiter'))
  ;({ context: kitchenContext, page: kitchen } = await openStaffSession(browser, manager, 'Kona Cook', 'kitchen'))
})

test.afterAll(async () => {
  await kitchenContext.close()
  await waiterContext.close()
  await managerContext.close()
})

test('a waiter takes an order for an empty table, kitchen sees waiter name, and a guest joins the same tab', async ({
  page,
}) => {
  await openLiveScreen(kitchen, '/app/kitchen')
  await openLiveScreen(waiter, '/app/live')

  await waiter.getByRole('button', { name: 'Take order: Table T1', exact: true }).click()
  const picker = waiter.getByRole('dialog', { name: 'Take order · Table T1' })
  await expect(picker).toBeVisible()
  await expect(picker.getByText('Mango Lassi')).toBeVisible()

  await picker.getByRole('button', { name: 'Add Chicken Biryani', exact: true }).click()
  await picker.getByRole('button', { name: /Add to order/ }).click()
  await picker.getByRole('button', { name: 'Place order', exact: true }).click()
  await expect(picker).toBeHidden()

  // Waiter order opens Table T1 and reaches kitchen immediately with Wasim Waiter's name.
  const round1 = kitchen.getByRole('region', { name: 'New orders' }).getByRole('article', { name: 'Table T1, round 1' })
  await expect(round1).toBeVisible({ timeout: 15_000 })
  await expect(round1).toContainText('1 × Chicken Biryani')
  await expect(round1).toContainText('By Wasim Waiter')

  // Guest scans Table T1 afterwards: joins the same tab as round 2 and sees round 1 too.
  // Allow the 15s per-tab anti-flood window after the waiter's order before the guest submits.
  await page.waitForTimeout(14_000)
  await orderDishes(page, tables[0], ['Fish Curry'])
  await expect(page.getByRole('region', { name: 'Round 1', exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('region', { name: 'Round 2', exact: true })).toBeVisible({ timeout: 15_000 })

  const round2 = kitchen.getByRole('region', { name: 'New orders' }).getByRole('article', { name: 'Table T1, round 2' })
  await expect(round2).toBeVisible({ timeout: 15_000 })
  await expect(round2).toContainText('By guest')
})
