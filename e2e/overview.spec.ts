import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { callHelp, createStaff, openLiveScreen, orderDishes, setUpOrderingRestaurant } from './helpers'

// One restaurant for the whole file; the manager works the kitchen and the floor herself.
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

let managerContext: BrowserContext
let manager: Page
let tables: string[]

const stat = (name: string) => manager.getByRole('group', { name, exact: true }).getByRole('definition')

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  tables = await setUpOrderingRestaurant(manager, 'Overview Cafe', 2)
  await createStaff(manager, 'Wasi Waiter', 'waiter')
})

test.afterAll(async () => {
  await managerContext.close()
})

test("home is the overview: today's numbers count a paid table and leave out a table closed without payment", async ({ page }) => {
  await manager.goto('/app')
  await expect(manager.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible()
  await expect(stat('Orders today')).toHaveText('0')
  await expect(stat('Revenue today')).toHaveText('৳ 0')

  // A paid table: order, cook, serve, mark paid.
  await openLiveScreen(manager, '/app/kitchen')
  await orderDishes(page, tables[0], ['Mango Lassi'])
  const fresh = manager.getByRole('region', { name: 'New orders' }).getByRole('article', { name: 'Table T1, round 1' })
  await expect(fresh).toBeVisible({ timeout: 15_000 })
  await fresh.getByRole('button', { name: 'Accept', exact: true }).click()
  await manager
    .getByRole('region', { name: 'Preparing' })
    .getByRole('article', { name: 'Table T1, round 1' })
    .getByRole('button', { name: 'Mark ready' })
    .click()
  await manager
    .getByRole('region', { name: 'Ready', exact: true })
    .getByRole('article', { name: 'Table T1, round 1' })
    .getByRole('button', { name: 'Mark served' })
    .click()
  await expect(manager.getByRole('article', { name: 'Table T1, round 1' })).toHaveCount(0)
  await manager.goto('/app/live')
  manager.once('dialog', (dialog) => dialog.accept())
  await manager.getByRole('region', { name: 'Table T1', exact: true }).getByRole('button', { name: 'Mark paid & close table' }).click()
  await expect(manager.getByRole('region', { name: 'Table T1', exact: true })).toHaveCount(0)

  await openLiveScreen(manager, '/app')
  await expect(stat('Orders today')).toHaveText('1')
  await expect(stat('Revenue today')).toHaveText('৳ 120')
  await expect(stat('Paid tables today')).toHaveText('1')
  await expect(stat('Closed without payment')).toHaveText('0')

  // A help call opens a tab with no orders at T2: it shows up live, then closes without payment.
  await page.goto(tables[1])
  await callHelp(page, 'Water')
  await expect(stat('Open tables')).toHaveText('1', { timeout: 15_000 })
  await expect(stat('Open calls')).toHaveText('1')
  await expect(manager.getByRole('listitem', { name: 'Table T2: Wants water' })).toContainText('Waiting')

  await manager.goto('/app/live')
  const card = manager.getByRole('region', { name: 'Table T2', exact: true })
  await expect(card).toContainText('No orders yet.')
  await expect(card.getByRole('button', { name: 'Mark paid & close table' })).toHaveCount(0)
  manager.once('dialog', (dialog) => dialog.accept())
  await card.getByRole('button', { name: 'Close without payment' }).click()
  await expect(card).toHaveCount(0)
  // Closing the tab cancelled the call: the customer's note clears.
  await expect(page.getByRole('status', { name: 'Help requests' })).toHaveText('', { timeout: 15_000 })

  await manager.goto('/app')
  await expect(stat('Closed without payment')).toHaveText('1')
  await expect(stat('Paid tables today')).toHaveText('1')
  await expect(stat('Revenue today')).toHaveText('৳ 120')
  await expect(stat('Open tables')).toHaveText('0')
  await expect(stat('Open calls')).toHaveText('0')

  // The old /app/overview address still works.
  await manager.goto('/app/overview')
  await expect(manager).toHaveURL(/\/app$/)
  await expect(stat('Orders today')).toHaveText('1')
})

test("the Staff screen and the overview show each waiter's shift and push status", async () => {
  await manager.goto('/app/staff')
  const row = manager.getByRole('row', { name: /Wasi Waiter/ })
  await expect(row).toContainText('Off shift')
  await expect(row).toContainText('Not enabled')

  await manager.goto('/app')
  const team = manager.getByRole('table', { name: 'Waiters and managers' })
  await expect(team.getByRole('row', { name: /Wasi Waiter/ })).toContainText('Off shift')
  await expect(team.getByRole('row', { name: /Wasi Waiter/ })).toContainText('Not enabled')
  await expect(team.getByRole('row', { name: /Maya Manager/ })).toContainText('Not enabled')
})
