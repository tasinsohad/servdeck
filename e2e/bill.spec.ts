import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { computeBill } from '../src/lib/bill/compute'
import { formatTaka } from '../src/lib/money'
import { openLiveScreen, openStaffSession, orderDishes, setUpOrderingRestaurant } from './helpers'

// One restaurant: VAT 5 % on top, service charge 10 %, bKash on. T1 is paid by a manager, T2 by a waiter.
test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

const TERMS = { vatBp: 500, vatInclusive: false, serviceBp: 1000 }
// Chicken Biryani ৳ 250 + Mango Lassi ৳ 120
const SUBTOTAL = 37000
const TRX = `E2E${Math.random().toString(36).slice(2, 10).toUpperCase()}`

let managerContext: BrowserContext
let manager: Page
let kitchenContext: BrowserContext
let kitchen: Page
let waiterContext: BrowserContext
let waiter: Page
let tables: string[]

async function serve(label: string, staff: Page) {
  const ticket = kitchen.getByRole('region', { name: 'New orders' }).getByRole('article', { name: `Table ${label}, round 1` })
  await expect(ticket).toBeVisible({ timeout: 15_000 })
  await ticket.getByRole('button', { name: 'Accept', exact: true }).click()
  await kitchen
    .getByRole('region', { name: 'Preparing' })
    .getByRole('article', { name: `Table ${label}, round 1` })
    .getByRole('button', { name: 'Mark ready' })
    .click()
  const round = staff.getByRole('region', { name: `Table ${label}`, exact: true }).getByRole('article', { name: 'Round 1' })
  await expect(round).toContainText('Ready', { timeout: 15_000 })
  await round.getByRole('button', { name: 'Mark served' }).click()
  await expect(round).toContainText('Served')
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  tables = await setUpOrderingRestaurant(manager, 'Bill Cafe', 2)
  ;({ context: kitchenContext, page: kitchen } = await openStaffSession(browser, manager, 'Kona Cook', 'kitchen'))
  ;({ context: waiterContext, page: waiter } = await openStaffSession(browser, manager, 'Wasi Waiter', 'waiter'))
})

test.afterAll(async () => {
  await waiterContext.close()
  await kitchenContext.close()
  await managerContext.close()
})

test('the bill end to end: settings, guest breakdown, discount, split payment, receipt, reused transaction ID', async ({ page }) => {
  // 1. Settings: VAT 5 % on top, service charge 10 %, bKash on.
  await manager.goto('/app/settings')
  const bill = manager.getByRole('form', { name: 'Bill and tax settings' })
  await bill.getByLabel('Charge VAT').check()
  await bill.getByLabel('VAT rate (%)').fill('5')
  await bill.getByLabel('VAT added on top').check()
  await bill.getByLabel('Charge a service charge').check()
  await bill.getByLabel('Service charge rate (%)').fill('10')
  await bill.getByRole('button', { name: 'Save bill settings' }).click()
  await expect(bill.getByRole('status')).toHaveText('Bill settings saved')
  const bkash = manager.getByRole('form', { name: 'Payment method: bKash' })
  await bkash.getByRole('checkbox', { name: 'On' }).check()
  await bkash.getByLabel('Account number').fill('01712345678')
  await bkash.getByRole('button', { name: 'Save' }).click()
  await expect(bkash.getByRole('status')).toHaveText('Payment method saved')

  // 2. A guest orders two dishes; the kitchen cooks them and the waiter serves them.
  await openLiveScreen(kitchen, '/app/kitchen')
  await openLiveScreen(waiter, '/app/live')
  await orderDishes(page, tables[0], ['Chicken Biryani', 'Mango Lassi'])
  await serve('T1', waiter)

  // 3. My table shows the breakdown, matching the formula.
  const plain = computeBill(SUBTOTAL, TERMS, null)
  await expect(page.getByText('Subtotal', { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('Service charge 10 %', { exact: true })).toBeVisible()
  await expect(page.getByText('VAT 5 %', { exact: true })).toBeVisible()
  const guestTotal = page.getByText('Total', { exact: true }).locator('xpath=..')
  await expect(guestTotal).toContainText(formatTaka(plain.total))

  // 4. The manager gives a 10 % discount and takes a split payment: cash with change, the rest by bKash.
  const discounted = computeBill(SUBTOTAL, TERMS, { kind: 'percent', bp: 1000 })
  await openLiveScreen(manager, '/app/live')
  await manager.getByRole('region', { name: 'Table T1', exact: true }).getByRole('button', { name: 'Take payment' }).click()
  const panel = manager.getByRole('dialog', { name: 'Take payment · Table T1' })
  await expect(panel).toContainText(formatTaka(plain.total))
  await panel.getByRole('button', { name: 'Add discount' }).click()
  const discount = panel.getByRole('form', { name: 'Discount' })
  await discount.getByLabel('Discount (%)').fill('10')
  await discount.getByLabel('Reason', { exact: true }).fill('Regular guest')
  await discount.getByRole('button', { name: 'Apply discount' }).click()
  await expect(panel).toContainText('Reason: Regular guest')
  const payment1 = panel.getByRole('group', { name: 'Payment 1' })
  await expect(payment1.getByLabel('Amount (৳)')).toHaveValue(String(discounted.total / 100))
  await payment1.getByLabel('Amount (৳)').fill('200')
  await payment1.getByLabel('Amount received (৳)').fill('300')
  await expect(panel).toContainText('Change: ৳ 100')
  await panel.getByRole('button', { name: 'Add payment' }).click()
  const payment2 = panel.getByRole('group', { name: 'Payment 2' })
  await expect(payment2.getByLabel('Method')).toHaveValue('bkash')
  await expect(payment2.getByLabel('Amount (৳)')).toHaveValue(String((discounted.total - 20000) / 100))
  await payment2.getByLabel('Transaction ID').fill(TRX)
  await panel.getByRole('button', { name: 'Pay & close' }).click()
  await expect(panel.getByText('Paid · Bill #1', { exact: true })).toBeVisible({ timeout: 15_000 })

  // 5. The print page: bill number, total and both payments.
  const href = await panel.getByRole('link', { name: 'Print bill' }).getAttribute('href')
  const printed = await managerContext.newPage()
  await printed.goto((href ?? '').replace('?autoprint=1', ''))
  const receipt = printed.getByTestId('receipt')
  await expect(receipt).toContainText('Bill #1')
  await expect(receipt).toContainText(formatTaka(discounted.total))
  await expect(receipt).toContainText('Cash ৳ 200 · Received ৳ 300 · Change ৳ 100')
  await expect(receipt).toContainText('bKash')
  await expect(receipt).toContainText(TRX)
  await printed.close()
  await panel.getByRole('button', { name: 'Done', exact: true }).click()

  // 6 + 7. A waiter has no discount; the same transaction ID on another table is refused.
  await openLiveScreen(kitchen, '/app/kitchen')
  await orderDishes(page, tables[1], ['Fish Curry'])
  await serve('T2', waiter)
  await waiter.getByRole('region', { name: 'Table T2', exact: true }).getByRole('button', { name: 'Take payment' }).click()
  const waiterPanel = waiter.getByRole('dialog', { name: 'Take payment · Table T2' })
  const row = waiterPanel.getByRole('group', { name: 'Payment 1' })
  await expect(row.getByLabel('Method')).toHaveValue('cash', { timeout: 15_000 })
  await expect(waiterPanel.getByRole('button', { name: 'Add discount' })).toHaveCount(0)
  await row.getByLabel('Method').selectOption('bkash')
  await row.getByLabel('Transaction ID').fill(TRX.toLowerCase())
  await waiterPanel.getByRole('button', { name: 'Pay & close' }).click()
  await expect(waiterPanel.getByRole('alert')).toHaveText('This transaction ID was used on bill #1')
})

test('a discount given elsewhere: the open panel is refused once, then shows the new total and pays', async () => {
  // T2 is still open (served, unpaid). The waiter opens Take payment on a fresh screen.
  await openLiveScreen(waiter, '/app/live')
  await waiter.getByRole('region', { name: 'Table T2', exact: true }).getByRole('button', { name: 'Take payment' }).click()
  const waiterPanel = waiter.getByRole('dialog', { name: 'Take payment · Table T2' })
  const row = waiterPanel.getByRole('group', { name: 'Payment 1' })
  await expect(row.getByLabel('Amount (৳)')).not.toHaveValue('', { timeout: 15_000 })
  const before = await row.getByLabel('Amount (৳)').inputValue()

  // Meanwhile a manager gives T2 a 10 % discount from their own phone.
  await openLiveScreen(manager, '/app/live')
  await manager.getByRole('region', { name: 'Table T2', exact: true }).getByRole('button', { name: 'Take payment' }).click()
  const managerPanel = manager.getByRole('dialog', { name: 'Take payment · Table T2' })
  await managerPanel.getByRole('button', { name: 'Add discount' }).click()
  const discount = managerPanel.getByRole('form', { name: 'Discount' })
  await discount.getByLabel('Discount (%)').fill('10')
  await discount.getByLabel('Reason', { exact: true }).fill('Birthday treat')
  await discount.getByRole('button', { name: 'Apply discount' }).click()
  await expect(managerPanel).toContainText('Reason: Birthday treat')
  const managerRow = managerPanel.getByRole('group', { name: 'Payment 1' })
  await expect(managerRow.getByLabel('Amount (৳)')).not.toHaveValue(before)
  const after = await managerRow.getByLabel('Amount (৳)').inputValue()
  await manager.keyboard.press('Escape')

  // The waiter's panel still asks for the old total: Pay & close is refused, and the panel reloads the bill.
  await expect(row.getByLabel('Amount (৳)')).toHaveValue(before)
  await waiterPanel.getByRole('button', { name: 'Pay & close' }).click()
  await expect(waiterPanel.getByRole('alert')).toHaveText(`Payments must add up to ৳ ${after}`)
  await expect(waiterPanel).toContainText('Reason: Birthday treat')
  // The untouched prefilled payment follows the new total, so the table can now be paid.
  await expect(row.getByLabel('Amount (৳)')).toHaveValue(after)
  await waiterPanel.getByRole('button', { name: 'Pay & close' }).click()
  await expect(waiterPanel.getByText('Paid · Bill #2', { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(waiterPanel).toContainText(`৳ ${after}`)
})
