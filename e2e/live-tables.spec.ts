import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { openLiveScreen, openStaffSession, orderDishes, setUpOrderingRestaurant } from './helpers'

// One restaurant with a kitchen and a waiter login for the whole file; one table per test.
test.describe.configure({ mode: 'serial' })
// Each test drives three browsers through Realtime and polling; the 30 s default is too short.
test.setTimeout(120_000)

let managerContext: BrowserContext
let manager: Page
let kitchenContext: BrowserContext
let kitchen: Page
let waiterContext: BrowserContext
let waiter: Page
let tables: string[]

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  tables = await setUpOrderingRestaurant(manager, 'Live Cafe', 3)
  ;({ context: kitchenContext, page: kitchen } = await openStaffSession(browser, manager, 'Kona Cook', 'kitchen'))
  ;({ context: waiterContext, page: waiter } = await openStaffSession(browser, manager, 'Wasi Waiter', 'waiter'))
})

test.afterAll(async () => {
  await waiterContext.close()
  await kitchenContext.close()
  await managerContext.close()
})

test('full loop: order, cook, serve, mark paid; the next order opens a new tab', async ({ page }) => {
  await manager.goto('/app')
  await expect(manager.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Kitchen', exact: true })).toBeVisible()
  await expect(manager.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Live tables', exact: true })).toBeVisible()
  await waiter.goto('/app')
  await expect(waiter.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Kitchen', exact: true })).toHaveCount(0)
  await waiter.getByRole('link', { name: 'Open live tables' }).click()
  await expect(waiter).toHaveURL(/\/app\/live$/)

  await openLiveScreen(kitchen, '/app/kitchen')
  await openLiveScreen(waiter, '/app/live')
  await orderDishes(page, tables[0], ['Chicken Biryani', 'Mango Lassi'])

  const card = waiter.getByRole('region', { name: 'Table T1', exact: true })
  await expect(card).toBeVisible({ timeout: 15_000 })
  await expect(card.getByRole('article', { name: 'Round 1' })).toContainText('New')
  await expect(card).toContainText('৳ 370')
  await expect(card.getByRole('button', { name: 'Mark paid & close table' })).toBeDisabled()

  const fresh = kitchen.getByRole('region', { name: 'New orders' }).getByRole('article', { name: 'Table T1, round 1' })
  await expect(fresh).toBeVisible({ timeout: 15_000 })
  await fresh.getByRole('button', { name: 'Accept', exact: true }).click()
  await kitchen
    .getByRole('region', { name: 'Preparing' })
    .getByRole('article', { name: 'Table T1, round 1' })
    .getByRole('button', { name: 'Mark ready' })
    .click()
  await expect(
    kitchen.getByRole('region', { name: 'Ready', exact: true }).getByRole('article', { name: 'Table T1, round 1' }),
  ).toBeVisible()

  const round = card.getByRole('article', { name: 'Round 1' })
  await expect(round).toContainText('Ready', { timeout: 15_000 })
  await round.getByRole('button', { name: 'Mark served' }).click()
  await expect(round).toContainText('Served')
  const customerRound = page.getByRole('region', { name: 'Round 1', exact: true })
  await expect(customerRound.locator('[aria-current="step"]')).toHaveText('Served', { timeout: 15_000 })

  waiter.once('dialog', (dialog) => dialog.accept())
  await card.getByRole('button', { name: 'Mark paid & close table' }).click()
  await expect(waiter.getByRole('region', { name: 'Table T1', exact: true })).toHaveCount(0)
  await expect(page.getByText('Your bill is settled. Thank you!')).toBeVisible({ timeout: 30_000 })

  // The next order at T1 starts a new tab: round 1 again, and only the new amount on the bill.
  await orderDishes(page, tables[0], ['Mango Lassi'])
  await expect(page.getByRole('region', { name: /^Round \d+$/ })).toHaveCount(1)
  await expect(page.getByRole('region', { name: 'Round 1', exact: true })).toContainText('1 × Mango Lassi')
  await expect(page.getByText('Total so far: ৳ 120')).toBeVisible()
  await expect(waiter.getByRole('region', { name: 'Table T1', exact: true })).toContainText('৳ 120', { timeout: 15_000 })
})

test('with confirm-first-order on, a new table waits for a waiter before reaching the kitchen', async ({ page }) => {
  await manager.goto('/app/settings')
  const settings = manager.getByRole('form', { name: 'Restaurant settings' })
  await settings.getByLabel("Waiter confirms a new table's first order").check()
  await settings.getByRole('button', { name: 'Save settings' }).click()
  await expect(settings.getByRole('status')).toHaveText('Settings saved')

  await openLiveScreen(waiter, '/app/live')
  await orderDishes(page, tables[1], ['Fish Curry'])
  const customerRound = page.getByRole('region', { name: 'Round 1', exact: true })
  await expect(customerRound).toContainText('Waiting for staff to confirm')

  const card = waiter.getByRole('region', { name: 'Table T2', exact: true })
  const round = card.getByRole('article', { name: 'Round 1' })
  await expect(round).toContainText('Waiting for confirmation', { timeout: 15_000 })
  await expect(card).toContainText('New table — confirm')

  // A fresh kitchen board does not show it yet…
  await openLiveScreen(kitchen, '/app/kitchen')
  await expect(kitchen.getByRole('article', { name: 'Table T2, round 1' })).toHaveCount(0)

  // …until a waiter confirms it.
  await round.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(round).toContainText('New')
  await expect(
    kitchen.getByRole('region', { name: 'New orders' }).getByRole('article', { name: 'Table T2, round 1' }),
  ).toBeVisible({ timeout: 15_000 })
  await expect(customerRound.locator('[aria-current="step"]')).toHaveText('Placed', { timeout: 15_000 })

  await manager.goto('/app/settings')
  await settings.getByLabel("Waiter confirms a new table's first order").uncheck()
  await settings.getByRole('button', { name: 'Save settings' }).click()
  await expect(settings.getByRole('status')).toHaveText('Settings saved')
})

test('a table cannot be closed while an order is unfinished; an all-rejected table closes without payment', async ({ page }) => {
  await openLiveScreen(kitchen, '/app/kitchen')
  await openLiveScreen(waiter, '/app/live')
  await orderDishes(page, tables[2], ['Mango Lassi'])

  const card = waiter.getByRole('region', { name: 'Table T3', exact: true })
  await expect(card).toBeVisible({ timeout: 15_000 })
  await expect(card.getByRole('button', { name: 'Mark paid & close table' })).toBeDisabled()
  await expect(card).toContainText('Serve or reject every order before closing the table.')

  const ticket = kitchen.getByRole('region', { name: 'New orders' }).getByRole('article', { name: 'Table T3, round 1' })
  await expect(ticket).toBeVisible({ timeout: 15_000 })
  await ticket.getByRole('button', { name: 'Reject', exact: true }).click()
  await ticket.getByLabel('Reason').fill('Kitchen is closing')
  await ticket.getByRole('button', { name: 'Confirm rejection' }).click()

  await expect(card.getByRole('article', { name: 'Round 1' })).toContainText('Rejected', { timeout: 15_000 })
  await expect(card).toContainText('৳ 0')
  await expect(card.getByRole('button', { name: 'Mark paid & close table' })).toHaveCount(0)
  waiter.once('dialog', (dialog) => dialog.accept())
  await card.getByRole('button', { name: 'Close without payment' }).click()
  await expect(waiter.getByRole('region', { name: 'Table T3', exact: true })).toHaveCount(0)
})
