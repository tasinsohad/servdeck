import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { callHelp, setUpOrderingRestaurant } from './helpers'

// One restaurant for the whole file (sign-ups are rate limited); each test uses its own table.
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

let managerContext: BrowserContext
let manager: Page
let tables: string[]

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  tables = await setUpOrderingRestaurant(manager, 'Help Cafe', 3)
})

test.afterAll(async () => {
  await managerContext.close()
})

test('a customer calls for help from the menu; another call within 20 seconds is refused', async ({ page }) => {
  await page.goto(tables[1])
  await callHelp(page, 'Bring the bill')
  const status = page.getByRole('status', { name: 'Help requests' })
  await expect(status).toHaveText('Bring the bill: Waiter notified')

  await page.getByRole('button', { name: 'Help', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'How can we help?' })
  await dialog.getByRole('button', { name: 'Water', exact: true }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Please wait a moment before calling again.')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toHaveCount(0)

  // Asking for the bill again is not a new call: it gets the one already open.
  await callHelp(page, 'Bring the bill')
  await expect(status).toHaveText('Bring the bill: Waiter notified')

  // My table has the same button and shows the same call on a tab with no orders.
  await page.goto(`${tables[1]}/table`)
  await expect(page.getByRole('status', { name: 'Help requests' })).toHaveText('Bring the bill: Waiter notified')
  await expect(page.getByText('No orders yet.')).toBeVisible()
})
