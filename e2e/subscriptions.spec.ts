import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { addDays, dhakaToday } from '../src/lib/subscription/state'
import {
  logInAdmin,
  openRestaurant,
  removePlatformAdmin,
  seedPlatformAdmin,
  setSubscriptionEndsOn,
  type SeededAdmin,
} from './admin-helpers'
import { openLiveScreen, orderDishes, setUpOrderingRestaurant } from './helpers'

test.describe.configure({ mode: 'serial' })
test.setTimeout(300_000)

const RESTAURANT = `Subs Bistro ${Math.random().toString(36).slice(2, 6)}`

let owner: SeededAdmin
let support: SeededAdmin
let staffContext: BrowserContext
let staffPage: Page
let adminContext: BrowserContext
let adminPage: Page
let tables: string[]

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000)
  ;[owner, support] = await Promise.all([seedPlatformAdmin('owner'), seedPlatformAdmin('support')])
  staffContext = await browser.newContext()
  staffPage = await staffContext.newPage()
  tables = await setUpOrderingRestaurant(staffPage, RESTAURANT, 1)
  adminContext = await browser.newContext()
  adminPage = await adminContext.newPage()
})

test.afterAll(async () => {
  await adminContext.close()
  await staffContext.close()
  await Promise.all([removePlatformAdmin(owner), removePlatformAdmin(support)])
})

test('subscriptions & stats: bill feeds stats, owner assigns Standard + bKash + extends, pause blocks guests until renewed, support read-only', async ({
  page,
}) => {
  // 1. Place an order, cook & serve it (manager can act on kitchen and live), then pay the bill for stats/compare.
  const kitchenPage = await staffContext.newPage()
  try {
    await openLiveScreen(kitchenPage, '/app/kitchen')
    await openLiveScreen(staffPage, '/app/live')
    await orderDishes(page, tables[0], ['Chicken Biryani'])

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
  } finally {
    await kitchenPage.close()
  }

  // Manager checks Settings -> Subscription.
  await staffPage.goto('/app/settings/subscription')
  await expect(staffPage.getByRole('heading', { name: 'Subscription', exact: true })).toBeVisible()
  await expect(staffPage.getByText('Trial').first()).toBeVisible()

  // 2. Owner admin logs in, checks Stats & Compare, then assigns Standard with a bKash payment & extends 15 days.
  await logInAdmin(adminPage, owner)
  await openRestaurant(adminPage, RESTAURANT)

  await adminPage.getByRole('navigation', { name: 'Restaurant sections' }).getByRole('link', { name: 'Stats', exact: true }).click()
  await expect(adminPage.getByTestId('stats-revenue')).toHaveText('৳ 250')

  await adminPage.goto('/admin/restaurants/compare')
  await expect(adminPage.getByRole('link', { name: RESTAURANT, exact: true })).toBeVisible()

  await openRestaurant(adminPage, RESTAURANT)
  await adminPage.getByRole('navigation', { name: 'Restaurant sections' }).getByRole('link', { name: 'Subscription', exact: true }).click()

  const trialForm = adminPage.getByRole('form', { name: 'Start trial' })
  await trialForm.getByLabel('Trial days').fill('30')
  await trialForm.getByRole('button', { name: 'Start trial', exact: true }).click()
  await expect(adminPage.getByText('Started 30-day trial.')).toBeVisible({ timeout: 15_000 })

  const assignForm = adminPage.getByRole('form', { name: 'Assign plan' })
  await assignForm.getByRole('combobox', { name: 'Plan', exact: true }).selectOption('standard')
  await assignForm.getByLabel('Reference (optional)').fill('TRXSUB8E2E')
  await assignForm.getByRole('button', { name: 'Assign plan', exact: true }).click()
  await expect(adminPage.getByText('Assigned standard (paid).')).toBeVisible({ timeout: 15_000 })
  await expect(adminPage.getByText('TRXSUB8E2E')).toBeVisible()

  const extendForm = adminPage.getByRole('form', { name: 'Extend subscription' })
  await extendForm.getByLabel('Extra days').fill('15')
  await extendForm.getByLabel('Reason').fill('E2E goodwill extension')
  await extendForm.getByRole('button', { name: 'Extend subscription', exact: true }).click()
  await expect(adminPage.getByText(/Extended through/)).toBeVisible({ timeout: 15_000 })

  // 3. Move period past grace: staff sees red paused banner, guest sees paused menu; extending lifts both.
  await setSubscriptionEndsOn(RESTAURANT, addDays(dhakaToday(), -4))
  await staffPage.goto('/app')
  const banner = staffPage.getByTestId('subscription-banner')
  await expect(banner).toBeVisible()
  await expect(banner).toHaveAttribute('data-phase', 'paused')

  await expect(async () => {
    await page.goto(tables[0])
    await expect(page.getByText(/Ordering is paused right now/)).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 22_000 })

  await adminPage.reload()
  await expect(adminPage.getByTestId('subscription-phase')).toHaveText('Paused')
  const resumeForm = adminPage.getByRole('form', { name: 'Extend subscription' })
  await resumeForm.getByLabel('Extra days').fill('15')
  await resumeForm.getByLabel('Reason').fill('Renewed after payment')
  await resumeForm.getByRole('button', { name: 'Extend subscription', exact: true }).click()
  await expect(adminPage.getByTestId('subscription-phase')).not.toHaveText('Paused', { timeout: 15_000 })

  await page.reload()
  await expect(page.getByRole('button', { name: 'Add Chicken Biryani', exact: true })).toBeVisible()
  await staffPage.reload()
  await expect(staffPage.getByTestId('subscription-banner')).toHaveCount(0)

  // 4. Support admin sees subscription read-only.
  const supportContext = await staffPage.context().browser()!.newContext()
  const supportPage = await supportContext.newPage()
  try {
    await logInAdmin(supportPage, support)
    await openRestaurant(supportPage, RESTAURANT)
    await supportPage.getByRole('navigation', { name: 'Restaurant sections' }).getByRole('link', { name: 'Subscription', exact: true }).click()
    await expect(supportPage.getByText(/Only owner admins can start trials/)).toBeVisible()
    await expect(supportPage.getByRole('form', { name: 'Assign plan' })).toHaveCount(0)
  } finally {
    await supportContext.close()
  }
})
