import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import {
  logInAdmin,
  openRestaurant,
  removePlatformAdmin,
  seedPlatformAdmin,
  type SeededAdmin,
} from './admin-helpers'
import { openLiveScreen, orderDishes, setUpOrderingRestaurant } from './helpers'

test.describe.configure({ mode: 'serial' })
test.setTimeout(300_000)

const RESTAURANT = `Activity Bistro ${Math.random().toString(36).slice(2, 6)}`

let owner: SeededAdmin
let staffContext: BrowserContext
let staffPage: Page
let adminContext: BrowserContext
let adminPage: Page
let tables: string[]

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000)
  owner = await seedPlatformAdmin('owner')
  staffContext = await browser.newContext()
  staffPage = await staffContext.newPage()
  tables = await setUpOrderingRestaurant(staffPage, RESTAURANT, 1)
  adminContext = await browser.newContext()
  adminPage = await adminContext.newPage()
})

test.afterAll(async () => {
  await adminContext.close()
  await staffContext.close()
  await removePlatformAdmin(owner)
})

test('activity tracking: disclosures on /login & /terms, staff actions, record history, usage & people in Admin', async ({
  page,
}) => {
  // 1. Disclosure on /login and Terms & Privacy page
  await page.goto('/login')
  await expect(page.getByText('Servdeck records what is done on this account.')).toBeVisible()
  await page.getByRole('link', { name: 'Terms & Privacy' }).click()
  await expect(page).toHaveURL(/\/terms$/)
  await expect(page.getByRole('heading', { name: 'Terms & Privacy' })).toBeVisible()
  await expect(page.getByText('2 years')).toBeVisible()
  await expect(page.getByText('180 days')).toBeVisible()

  // 2. Place a guest order, cook, serve, and pay bill; flush usage beacons
  const kitchenPage = await staffContext.newPage()
  try {
    await openLiveScreen(kitchenPage, '/app/kitchen')
    await openLiveScreen(staffPage, '/app/live')
    await orderDishes(page, tables[0], ['Chicken Biryani'])
    // Flush guest usage batch via pagehide before leaving guest tab
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))

    const ticket = kitchenPage.getByRole('region', { name: 'New orders' }).getByRole('article', { name: 'Table T1, round 1' })
    await expect(ticket).toBeVisible({ timeout: 15_000 })
    await ticket.getByRole('button', { name: 'Accept', exact: true }).click()
    const preparing = kitchenPage.getByRole('region', { name: 'Preparing' }).getByRole('article', { name: 'Table T1, round 1' })
    await expect(preparing).toBeVisible({ timeout: 15_000 })
    await preparing.getByRole('button', { name: 'Mark ready', exact: true }).click()

    const card = staffPage.getByRole('region', { name: 'Table T1', exact: true })
    const round = card.getByRole('article', { name: 'Round 1' })
    await expect(round).toContainText('Ready', { timeout: 15_000 })
    await round.getByRole('button', { name: 'Mark served', exact: true }).click()
    await expect(round).toContainText('Served')

    await card.getByRole('button', { name: 'Take payment', exact: true }).click()
    const payDialog = staffPage.getByRole('dialog', { name: 'Take payment · Table T1' })
    await payDialog.getByRole('button', { name: 'Pay & close', exact: true }).click()
    await expect(payDialog.getByText('Paid · Bill #1', { exact: true })).toBeVisible({ timeout: 15_000 })
    await payDialog.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(payDialog).toBeHidden()

    await staffPage.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    await kitchenPage.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    await staffPage.waitForTimeout(800)
  } finally {
    await kitchenPage.close()
  }

  // 3. Admin views Activity, Record History, Usage, People, and Person detail
  await logInAdmin(adminPage, owner)
  await openRestaurant(adminPage, RESTAURANT)

  const tabs = adminPage.getByRole('navigation', { name: 'Restaurant sections' })
  await tabs.getByRole('link', { name: 'Activity', exact: true }).click()
  await expect(adminPage.getByText('Order placed').first()).toBeVisible({ timeout: 10_000 })
  await expect(adminPage.getByText('Order accepted').first()).toBeVisible()
  await expect(adminPage.getByText('Order served').first()).toBeVisible()
  await expect(adminPage.getByText('Bill paid').first()).toBeVisible()

  // Open Record History for Order #1
  await adminPage.getByRole('link', { name: /Order #1/ }).first().click()
  await expect(adminPage).toHaveURL(/\/admin\/restaurants\/.+\/history\/order\//)
  await expect(adminPage.getByText('Bill paid').first()).toBeVisible()

  // Open Usage tab
  await tabs.getByRole('link', { name: 'Usage', exact: true }).click()
  await expect(adminPage.getByRole('region', { name: 'Guest funnel and prints' })).toBeVisible()
  await expect(adminPage.getByText('Top screens')).toBeVisible()
  await expect(adminPage.getByRole('cell', { name: 'Live', exact: true }).first()).toBeVisible()

  // Open People tab & drill into the manager
  await tabs.getByRole('link', { name: 'People', exact: true }).click()
  const personLink = adminPage.getByRole('table').getByRole('link').first()
  await expect(personLink).toBeVisible()
  const personName = (await personLink.textContent()) ?? ''
  await personLink.click()
  await expect(adminPage.getByRole('heading', { name: personName.trim() })).toBeVisible()
  await expect(adminPage.getByText('Most visited screens')).toBeVisible()
  await expect(adminPage.getByText('Recent actions')).toBeVisible()

  // Global Activity feed
  await adminPage.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Activity' }).click()
  await expect(adminPage.getByRole('heading', { name: 'Platform activity' })).toBeVisible()
})
