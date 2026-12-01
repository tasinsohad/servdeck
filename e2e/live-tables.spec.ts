import { test, expect, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { openLiveScreen, openStaffSession, orderDishes, payTable, printFromPage, setUpOrderingRestaurant } from './helpers'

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

test('full loop: order, cook, serve, take payment; the next guest opens a new tab', async ({ browser, page }) => {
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
  await expect(card.getByRole('button', { name: 'Take payment' })).toBeDisabled()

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

  // Print bill before payment: a pro-forma receipt, marked NOT PAID, with no bill number.
  // It prints at the paper width saved on this device (Printer on this device).
  await waiter.evaluate(() =>
    localStorage.setItem('servdeck:printer', JSON.stringify({ deviceId: null, deviceName: null, paper: 58 })),
  )
  const proForma = await printFromPage(waiter, card.getByRole('button', { name: 'Print bill' }))
  expect(await proForma.pageRule()).toMatch(/size: 58mm \d+mm/)
  const proFormaReceipt = proForma.receipt
  await expect(proFormaReceipt).toContainText('NOT PAID')
  await expect(proFormaReceipt).toContainText('1 × Chicken Biryani')
  await expect(proFormaReceipt).toContainText('৳ 370')
  await expect(proFormaReceipt).not.toContainText('Bill #')
  await proForma.finish()
  await waiter.evaluate(() => localStorage.removeItem('servdeck:printer'))

  // Take payment: the bill panel shows the lines and the total, prefilled as one cash payment.
  await card.getByRole('button', { name: 'Take payment' }).click()
  const panel = waiter.getByRole('dialog', { name: 'Take payment · Table T1' })
  await expect(panel).toContainText('1 × Chicken Biryani')
  await expect(panel).toContainText('Subtotal')
  await expect(panel.getByRole('group', { name: 'Payment 1' }).getByLabel('Amount (৳)')).toHaveValue('370')
  await expect(panel).toContainText('Payments match the total')
  // A waiter cannot give a discount.
  await expect(panel.getByRole('button', { name: 'Add discount' })).toHaveCount(0)
  // Cash received shows the change.
  await panel.getByRole('group', { name: 'Payment 1' }).getByLabel('Amount received (৳)').fill('500')
  await expect(panel).toContainText('Change: ৳ 130')
  await panel.getByRole('button', { name: 'Pay & close' }).click()
  await expect(panel.getByText('Paid · Bill #1', { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(waiter.getByRole('region', { name: 'Table T1', exact: true })).toHaveCount(0)
  // Print bill after payment: the receipt carries the bill number, the total and the payment with its change.
  // It prints from this page: no new tab, and the print dialog shows only the receipt.
  const printing = await printFromPage(waiter, panel.getByRole('button', { name: 'Print bill' }))
  const receipt = printing.receipt
  await expect(receipt).toContainText('Bill #1')
  await expect(receipt).toContainText('Total')
  await expect(receipt).toContainText('৳ 370')
  await expect(receipt).toContainText('Cash ৳ 370 · Received ৳ 500 · Change ৳ 130')
  await expect(receipt).not.toContainText('NOT PAID')
  await printing.finish()
  await panel.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(panel).toHaveCount(0)
  await expect(page.getByText('Your bill is settled. Thank you!')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Scan table QR to order again' })).toBeVisible()

  // The settled phone cannot order again by refreshing; a new guest at T1 opens a new tab (round 1 again).
  const nextContext = await browser.newContext()
  const nextGuest = await nextContext.newPage()
  await orderDishes(nextGuest, tables[0], ['Mango Lassi'])
  await expect(nextGuest.getByRole('region', { name: /^Round \d+$/ })).toHaveCount(1)
  await expect(nextGuest.getByRole('region', { name: 'Round 1', exact: true })).toContainText('1 × Mango Lassi')
  await expect(nextGuest.getByText('Total so far: ৳ 120')).toBeVisible()
  await nextContext.close()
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
  await expect(card.getByRole('button', { name: 'Take payment' })).toBeDisabled()
  await expect(card).toContainText('Serve or reject every order before closing the table.')

  const ticket = kitchen.getByRole('region', { name: 'New orders' }).getByRole('article', { name: 'Table T3, round 1' })
  await expect(ticket).toBeVisible({ timeout: 15_000 })
  await ticket.getByRole('button', { name: 'Reject', exact: true }).click()
  await ticket.getByLabel('Reason').fill('Kitchen is closing')
  await ticket.getByRole('button', { name: 'Confirm rejection' }).click()

  await expect(card.getByRole('article', { name: 'Round 1' })).toContainText('Rejected', { timeout: 15_000 })
  await expect(card).toContainText('৳ 0')
  await expect(card.getByRole('button', { name: 'Take payment' })).toHaveCount(0)
  waiter.once('dialog', (dialog) => dialog.accept())
  await card.getByRole('button', { name: 'Close without payment' }).click()
  await expect(waiter.getByRole('region', { name: 'Table T3', exact: true })).toHaveCount(0)
})

test('a double tap on Pay & close makes one bill: the next table gets the next number', async () => {
  // T2 (confirmed in the test above) and T1's new tab (the full loop's last order) are cooking: finish both.
  await openLiveScreen(kitchen, '/app/kitchen')
  await openLiveScreen(waiter, '/app/live')
  for (const table of ['T2', 'T1']) {
    const ticket = kitchen.getByRole('region', { name: 'New orders' }).getByRole('article', { name: `Table ${table}, round 1` })
    await expect(ticket).toBeVisible({ timeout: 15_000 })
    await ticket.getByRole('button', { name: 'Accept', exact: true }).click()
    await kitchen
      .getByRole('region', { name: 'Preparing' })
      .getByRole('article', { name: `Table ${table}, round 1` })
      .getByRole('button', { name: 'Mark ready' })
      .click()
    const round = waiter.getByRole('region', { name: `Table ${table}`, exact: true }).getByRole('article', { name: 'Round 1' })
    await expect(round).toContainText('Ready', { timeout: 15_000 })
    await round.getByRole('button', { name: 'Mark served' }).click()
    await expect(round).toContainText('Served')
  }

  // Two clicks in the same instant, before the button can turn itself off: both send the panel's one request id.
  const doubleTap = async (button: Locator) => {
    await button.evaluate((element: HTMLElement) => {
      element.click()
      element.click()
    })
  }
  expect(await payTable(waiter, 'T2', doubleTap)).toBe(2)
  await expect(waiter.getByRole('region', { name: 'Table T2', exact: true })).toHaveCount(0)
  expect(await payTable(waiter, 'T1')).toBe(3)
})

test('a manager closes a served table as a walk-out with a reason; a waiter cannot; the table is free again', async ({ browser, page }) => {
  await openLiveScreen(kitchen, '/app/kitchen')
  await openLiveScreen(waiter, '/app/live')
  await orderDishes(page, tables[2], ['Fish Curry'])
  const ticket = kitchen.getByRole('region', { name: 'New orders' }).getByRole('article', { name: 'Table T3, round 1' })
  await expect(ticket).toBeVisible({ timeout: 15_000 })
  await ticket.getByRole('button', { name: 'Accept', exact: true }).click()
  await kitchen
    .getByRole('region', { name: 'Preparing' })
    .getByRole('article', { name: 'Table T3, round 1' })
    .getByRole('button', { name: 'Mark ready' })
    .click()
  const waiterCard = waiter.getByRole('region', { name: 'Table T3', exact: true })
  const round = waiterCard.getByRole('article', { name: 'Round 1' })
  await expect(round).toContainText('Ready', { timeout: 15_000 })
  await round.getByRole('button', { name: 'Mark served' }).click()
  await expect(round).toContainText('Served')

  // A waiter can only take payment for a served table.
  await expect(waiterCard.getByRole('button', { name: 'Take payment' })).toBeEnabled()
  await expect(waiterCard.getByRole('button', { name: 'Close without payment' })).toHaveCount(0)

  // The guests left without paying: a manager closes it with a reason.
  await openLiveScreen(manager, '/app/live')
  const card = manager.getByRole('region', { name: 'Table T3', exact: true })
  await card.getByRole('button', { name: 'Close without payment' }).click()
  const dialog = manager.getByRole('dialog', { name: 'Close Table T3 without payment?' })
  await dialog.getByLabel('Reason').fill('Guests left without paying')
  await dialog.getByRole('button', { name: 'Close without payment' }).click()
  await expect(card).toHaveCount(0)
  await expect(waiterCard).toHaveCount(0, { timeout: 15_000 })

  // The table is free: the next guest opens a new tab with only its own amount.
  const nextContext = await browser.newContext()
  const nextGuest = await nextContext.newPage()
  await orderDishes(nextGuest, tables[2], ['Mango Lassi'])
  await expect(nextGuest.getByRole('region', { name: /^Round \d+$/ })).toHaveCount(1)
  await expect(nextGuest.getByText('Total so far: ৳ 120')).toBeVisible()
  await nextContext.close()
  await expect(waiter.getByRole('region', { name: 'Table T3', exact: true })).toContainText('৳ 120', { timeout: 15_000 })
})
