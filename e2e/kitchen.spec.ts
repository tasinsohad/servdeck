import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { openLiveScreen, openStaffSession, orderDishes, setUpOrderingRestaurant } from './helpers'

// One restaurant and one kitchen login for the whole file; one table per ordering test.
test.describe.configure({ mode: 'serial' })

let managerContext: BrowserContext
let manager: Page
let kitchenContext: BrowserContext
let kitchen: Page
let tables: string[]

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  tables = await setUpOrderingRestaurant(manager, 'Kitchen Cafe', 3)
  ;({ context: kitchenContext, page: kitchen } = await openStaffSession(browser, manager, 'Kona Cook', 'kitchen'))
})

test.afterAll(async () => {
  await kitchenContext.close()
  await managerContext.close()
})

test('kitchen staff get the kitchen board and not the manager pages', async () => {
  await kitchen.goto('/app')
  const nav = kitchen.getByRole('navigation', { name: 'Main' })
  await expect(nav.getByRole('link', { name: 'Kitchen', exact: true })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Live tables', exact: true })).toHaveCount(0)
  await expect(nav.getByRole('link', { name: 'Menu', exact: true })).toHaveCount(0)
  await kitchen.getByRole('link', { name: 'Open the kitchen board' }).click()
  await expect(kitchen).toHaveURL(/\/app\/kitchen$/)
  await expect(kitchen.getByRole('heading', { level: 1, name: 'Kitchen', exact: true })).toBeVisible()
})

test('a new order reaches the kitchen live; accepting with an ETA starts the customer countdown', async ({ page }) => {
  await openLiveScreen(kitchen, '/app/kitchen')
  await orderDishes(page, tables[0], ['Chicken Biryani'])

  // Pushed by Realtime: no reload, and well inside the 30 s fallback refresh.
  const fresh = kitchen.getByRole('region', { name: 'New orders' }).getByRole('article', { name: 'Table T1, round 1' })
  await expect(fresh).toBeVisible({ timeout: 15_000 })
  await expect(fresh).toContainText('1 × Chicken Biryani')
  // Every order has a number, unique in the restaurant: the first of a fresh one is #1, on both screens.
  await expect(fresh.getByText('#1', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Round 1', exact: true }).getByText('Order #1', { exact: true })).toBeVisible()
  await expect(fresh.getByLabel('Wait (minutes)')).toHaveValue('20')
  await fresh.getByRole('button', { name: '−5 min' }).click()
  await expect(fresh.getByLabel('Wait (minutes)')).toHaveValue('15')
  await fresh.getByRole('button', { name: 'Accept', exact: true }).click()

  const preparing = kitchen.getByRole('region', { name: 'Preparing' }).getByRole('article', { name: 'Table T1, round 1' })
  await expect(preparing).toContainText(/Due in 1[45] min/)
  const round = page.getByRole('region', { name: 'Round 1', exact: true })
  await expect(round.locator('[aria-current="step"]')).toHaveText('Preparing', { timeout: 15_000 })
  await expect(round.getByText(/^Ready in about 1[45]:\d{2}$/)).toBeVisible()

  await preparing.getByRole('button', { name: 'Mark ready' }).click()
  await expect(
    kitchen.getByRole('region', { name: 'Ready', exact: true }).getByRole('article', { name: 'Table T1, round 1' }),
  ).toBeVisible()
  await expect(round.locator('[aria-current="step"]')).toHaveText('Ready', { timeout: 15_000 })
  await expect(round.getByText(/^Ready in about/)).toHaveCount(0)
})

test('the kitchen rejects an order with a reason the customer sees', async ({ page }) => {
  await openLiveScreen(kitchen, '/app/kitchen')
  await orderDishes(page, tables[1], ['Mango Lassi'])

  const ticket = kitchen.getByRole('region', { name: 'New orders' }).getByRole('article', { name: 'Table T2, round 1' })
  await expect(ticket).toBeVisible({ timeout: 15_000 })
  await ticket.getByRole('button', { name: 'Reject', exact: true }).click()
  await ticket.getByLabel('Reason').fill('Out of mangoes')
  await ticket.getByRole('button', { name: 'Confirm rejection' }).click()
  await expect(kitchen.getByRole('article', { name: 'Table T2, round 1' })).toHaveCount(0)

  const round = page.getByRole('region', { name: 'Round 1', exact: true })
  await expect(round).toContainText('Not accepted: Out of mangoes', { timeout: 15_000 })
  await expect(round.getByRole('list', { name: 'Order progress' })).toHaveCount(0)
  await expect(page.getByText('Total so far: ৳ 0')).toBeVisible()
})

test('the kitchen marks a dish sold out for today and back in stock', async ({ page }) => {
  await kitchen.goto('/app/kitchen')
  const list = kitchen.getByRole('region', { name: 'Sold out today' })
  try {
    await list.getByRole('button', { name: 'Mark sold out: Fish Curry' }).click()
    await expect(list.getByRole('button', { name: 'Mark in stock: Fish Curry' })).toBeVisible()

    await page.goto(tables[2])
    await expect(page.getByRole('article', { name: 'Fish Curry', exact: true })).toContainText('Unavailable today')
    await expect(page.getByRole('button', { name: 'Add Fish Curry', exact: true })).toHaveCount(0)

    await list.getByRole('button', { name: 'Mark in stock: Fish Curry' }).click()
    await expect(list.getByRole('button', { name: 'Mark sold out: Fish Curry' })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('button', { name: 'Add Fish Curry', exact: true })).toBeVisible()
  } finally {
    // never leave the dish sold out for later tests, even if an assertion above failed
    await kitchen.goto('/app/kitchen')
    const inStock = list.getByRole('button', { name: 'Mark in stock: Fish Curry' })
    const soldOut = list.getByRole('button', { name: 'Mark sold out: Fish Curry' })
    // wait for the board itself (not the loading skeleton) before deciding whether a click is needed
    await expect(inStock.or(soldOut)).toBeVisible()
    if (await inStock.count()) await inStock.click()
    await expect(soldOut).toBeVisible()
  }
})
