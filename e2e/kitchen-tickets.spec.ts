import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { openLiveScreen, openStaffSession, orderDishes, setUpOrderingRestaurant } from './helpers'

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
  tables = await setUpOrderingRestaurant(manager, 'Ticket Station Bistro', 1)
  ;({ context: kitchenContext, page: kitchen } = await openStaffSession(browser, manager, 'Sajib Cook', 'kitchen'))
})

test.afterAll(async () => {
  await kitchenContext.close()
  await managerContext.close()
})

test('a printer-station device prints each new order once and supports manual reprint', async ({ page }) => {
  await openLiveScreen(kitchen, '/app/kitchen')

  // Stub window.print so every station print emits afterprint cleanly and increments our counter.
  await kitchen.evaluate(() => {
    const win = window as unknown as { ticketPrints: number }
    win.ticketPrints = 0
    window.print = () => {
      win.ticketPrints += 1
      window.dispatchEvent(new Event('afterprint'))
    }
  })

  const toggle = kitchen.getByRole('switch', { name: 'This device prints kitchen tickets' })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')

  await orderDishes(page, tables[0], ['Fish Curry'])
  const ticket = kitchen.getByRole('region', { name: 'New orders' }).getByRole('article', { name: 'Table T1, round 1' })
  await expect(ticket).toBeVisible({ timeout: 15_000 })

  // Station claims and prints order #1 exactly once.
  await expect.poll(() => kitchen.evaluate(() => (window as unknown as { ticketPrints: number }).ticketPrints), {
    timeout: 15_000,
  }).toBe(1)

  // Manual Print ticket button reprints without claiming again.
  await ticket.getByRole('button', { name: /Print ticket #1/ }).click()
  await expect.poll(() => kitchen.evaluate(() => (window as unknown as { ticketPrints: number }).ticketPrints), {
    timeout: 10_000,
  }).toBe(2)

  // Reloading keeps station enabled and does not claim or print the already-claimed order again.
  await kitchen.reload()
  await expect(kitchen.getByRole('switch', { name: 'This device prints kitchen tickets' })).toHaveAttribute('aria-checked', 'true')
  await kitchen.evaluate(() => {
    const win = window as unknown as { ticketPrints: number }
    win.ticketPrints = 0
    window.print = () => {
      win.ticketPrints += 1
      window.dispatchEvent(new Event('afterprint'))
    }
  })
  await expect(kitchen.getByRole('article', { name: 'Table T1, round 1' })).toBeVisible({ timeout: 15_000 })
  await kitchen.waitForTimeout(1500)
  const printsAfterReload = await kitchen.evaluate(() => (window as unknown as { ticketPrints: number }).ticketPrints)
  expect(printsAfterReload).toBe(0)
})
