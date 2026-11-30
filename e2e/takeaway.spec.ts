import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { openLiveScreen, openStaffSession, setUpOrderingRestaurant } from './helpers'

test.describe.configure({ mode: 'serial' })

let managerContext: BrowserContext
let manager: Page
let kitchenContext: BrowserContext
let kitchen: Page
let counterUrl: string

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  await setUpOrderingRestaurant(manager, 'Takeaway Kitchen', 1)
  ;({ context: kitchenContext, page: kitchen } = await openStaffSession(browser, manager, 'Kabir Cook', 'kitchen'))

  await manager.goto('/app/tables')
  const href = await manager.getByRole('link', { name: 'Open the takeaway page', exact: true }).getAttribute('href')
  if (!href) throw new Error('missing takeaway counter QR link')
  counterUrl = href
})

test.afterAll(async () => {
  await kitchenContext.close()
  await managerContext.close()
})

test('staff takeaway parcel goes kitchen -> ready -> payment -> handed over and closes', async () => {
  await openLiveScreen(kitchen, '/app/kitchen')
  await openLiveScreen(manager, '/app/live')

  await manager.getByRole('button', { name: 'New takeaway', exact: true }).click()
  const customerDialog = manager.getByRole('dialog', { name: 'New takeaway', exact: true })
  await customerDialog.getByLabel('Customer name').fill('Rahim')
  await customerDialog.getByRole('button', { name: 'Choose dishes', exact: true }).click()

  const picker = manager.getByRole('dialog', { name: /Take order · New takeaway · Rahim/ })
  await picker.getByRole('button', { name: 'Add Fish Curry', exact: true }).click()
  await picker.getByRole('button', { name: /Add to order/ }).click()
  await picker.getByRole('button', { name: 'Place order', exact: true }).click()
  await expect(picker).toBeHidden()

  const kTicket = kitchen.getByRole('region', { name: 'New orders' }).getByRole('article', { name: /Parcel #1 · Rahim, round 1/ })
  await expect(kTicket).toBeVisible({ timeout: 15_000 })
  await expect(kTicket).toContainText('Takeaway')
  await kTicket.getByRole('button', { name: 'Accept', exact: true }).click()
  const preparing = kitchen.getByRole('region', { name: 'Preparing' }).getByRole('article', { name: /Parcel #1 · Rahim, round 1/ })
  await expect(preparing).toBeVisible({ timeout: 15_000 })
  await preparing.getByRole('button', { name: 'Mark ready', exact: true }).click()

  const parcelCard = manager.getByRole('region', { name: 'Parcel #1 · Rahim', exact: true })
  await expect(parcelCard).toContainText('Ready for pickup', { timeout: 15_000 })

  // Pay before hand-over: parcel stays open as Paid · Bill #1.
  await parcelCard.getByRole('button', { name: 'Take payment', exact: true }).click()
  const payDialog = manager.getByRole('dialog', { name: 'Take payment · Parcel #1 · Rahim' })
  await payDialog.getByRole('button', { name: 'Pay & close', exact: true }).click()
  await expect(payDialog.getByText('Paid · Bill #1', { exact: true })).toBeVisible({ timeout: 15_000 })
  await payDialog.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(parcelCard).toContainText('Paid · Bill #1')

  // Handed over closes the paid parcel.
  manager.once('dialog', (d) => d.accept())
  await parcelCard.getByRole('button', { name: 'Handed over', exact: true }).click()
  await expect(parcelCard).toBeHidden({ timeout: 15_000 })
})

test('counter-QR guest enters name, gets a parcel number and sees Ready when cooked', async ({ page }) => {
  await openLiveScreen(kitchen, '/app/kitchen')
  await page.goto(counterUrl)

  await page.getByRole('button', { name: 'Add Fish Curry', exact: true }).click()
  await page.getByRole('button', { name: 'Add to cart' }).click()
  await page.getByRole('button', { name: /View cart/ }).click()

  const cartDialog = page.getByRole('dialog', { name: 'Your cart' })
  await cartDialog.getByLabel('Your name').fill('Karim')
  await cartDialog.getByRole('button', { name: 'Place order', exact: true }).click()

  await expect(page).toHaveURL(new RegExp(`${counterUrl}/[0-9a-f-]+$`))
  await expect(page.getByRole('heading', { name: /Parcel #2 · Karim/ })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('Sent to the kitchen')).toBeVisible()

  const kTicket = kitchen.getByRole('region', { name: 'New orders' }).getByRole('article', { name: /Parcel #2 · Karim, round 1/ })
  await expect(kTicket).toBeVisible({ timeout: 15_000 })
  await kTicket.getByRole('button', { name: 'Accept', exact: true }).click()
  const preparing = kitchen.getByRole('region', { name: 'Preparing' }).getByRole('article', { name: /Parcel #2 · Karim, round 1/ })
  await expect(preparing).toBeVisible({ timeout: 15_000 })
  await preparing.getByRole('button', { name: 'Mark ready', exact: true }).click()

  await expect(page.getByText('Ready — collect at the counter')).toBeVisible({ timeout: 15_000 })
})
