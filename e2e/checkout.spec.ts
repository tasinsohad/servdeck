import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { orderDishes, setUpOrderingRestaurant } from './helpers'

// One restaurant for the whole file (fewer sign-ups); one table per test so each test has its own tab.
test.describe.configure({ mode: 'serial' })

let managerContext: BrowserContext
let manager: Page
let tables: string[]

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  tables = await setUpOrderingRestaurant(manager, 'Checkout Cafe', 3)
})

test.afterAll(async () => {
  await managerContext.close()
})

test('a customer places an order and follows it on My table', async ({ page }) => {
  await orderDishes(page, tables[0], ['Chicken Biryani', 'Mango Lassi'])

  await expect(page.getByRole('heading', { name: 'My table', exact: true })).toBeVisible()
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow')
  const round = page.getByRole('region', { name: 'Round 1', exact: true })
  await expect(round).toContainText('1 × Chicken Biryani')
  await expect(round).toContainText('1 × Mango Lassi')
  await expect(round.locator('[aria-current="step"]')).toHaveText('Placed')
  await expect(page.getByText('Total so far: ৳ 370')).toBeVisible()

  await page.getByRole('link', { name: 'Order more' }).click()
  await expect(page).toHaveURL(new RegExp(`${tables[0]}$`))
  // the cart was emptied when the order went through
  await expect(page.getByRole('article', { name: 'Mango Lassi', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /^View cart/ })).toHaveCount(0)
  await page.getByRole('link', { name: 'My table', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Round 1', exact: true })).toBeVisible()
})

test('a dish sold out after it went into the cart is refused at checkout and the cart is kept', async ({ page }) => {
  await page.goto(tables[1])
  for (const dish of ['Mango Lassi', 'Fish Curry']) {
    await page.getByRole('button', { name: `Add ${dish}`, exact: true }).click()
    await page.getByRole('dialog', { name: dish }).getByRole('button', { name: /^Add to cart/ }).click()
  }

  await manager.goto('/app/menu')
  try {
    await manager.getByRole('button', { name: 'Mark unavailable: Fish Curry', exact: true }).click()
    await expect(manager.getByRole('button', { name: 'Mark available: Fish Curry', exact: true })).toBeVisible()

    await page.getByRole('button', { name: /^View cart/ }).click()
    const cart = page.getByRole('dialog', { name: 'Your cart' })
    await cart.getByRole('button', { name: 'Place order', exact: true }).click()
    await expect(cart.getByRole('alert')).toHaveText("Some items can't be ordered. Remove them and try again.")
    await expect(cart.getByRole('listitem', { name: 'Fish Curry', exact: true })).toContainText('Sold out — please remove it')
    await expect(cart.getByRole('listitem', { name: 'Mango Lassi', exact: true })).not.toContainText('Sold out')
    await expect(page).not.toHaveURL(/\/table$/)

    await cart.getByRole('button', { name: 'Remove Fish Curry', exact: true }).click()
    await cart.getByRole('button', { name: 'Place order', exact: true }).click()
    await expect(page).toHaveURL(/\/table$/)
    const round = page.getByRole('region', { name: 'Round 1', exact: true })
    await expect(round).toContainText('1 × Mango Lassi')
    await expect(round).not.toContainText('Fish Curry')

  } finally {
    // never leave the dish unavailable for later tests, even if an assertion above failed
    await manager.goto('/app/menu')
    const makeAvailable = manager.getByRole('button', { name: 'Mark available: Fish Curry', exact: true })
    const makeUnavailable = manager.getByRole('button', { name: 'Mark unavailable: Fish Curry', exact: true })
    // wait for the menu itself (not the loading skeleton) before deciding whether a click is needed
    await expect(makeAvailable.or(makeUnavailable)).toBeVisible()
    if (await makeAvailable.count()) await makeAvailable.click()
    await expect(makeUnavailable).toBeVisible()
  }
})

test('retrying after a lost response places the order only once', async ({ page }) => {
  await page.goto(tables[2])
  await page.getByRole('button', { name: 'Add Mango Lassi', exact: true }).click()
  await page.getByRole('dialog', { name: 'Mango Lassi' }).getByRole('button', { name: /^Add to cart/ }).click()
  await page.getByRole('button', { name: /^View cart/ }).click()
  const cart = page.getByRole('dialog', { name: 'Your cart' })

  // The first Place order reaches the server, which places the order, but the phone never hears back.
  let dropped = false
  await page.route(`**${tables[2]}`, async (route) => {
    if (route.request().method() !== 'POST' || dropped) return route.continue()
    dropped = true
    await route.fetch()
    await route.abort('failed')
  })
  await cart.getByRole('button', { name: 'Place order', exact: true }).click()
  await expect(cart.getByRole('alert')).toHaveText("Couldn't reach the restaurant. Check your connection and try again.")
  expect(dropped).toBe(true)

  // Same cart, same request id: the server returns the order it already placed.
  await cart.getByRole('button', { name: 'Place order', exact: true }).click()
  await expect(page).toHaveURL(/\/table$/)
  await expect(page.getByRole('region', { name: /^Round \d+$/ })).toHaveCount(1)
  await expect(page.getByRole('region', { name: 'Round 1', exact: true })).toContainText('1 × Mango Lassi')
  await expect(page.getByText('Total so far: ৳ 120')).toBeVisible()
})
