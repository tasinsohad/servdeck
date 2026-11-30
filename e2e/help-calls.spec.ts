import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { callHelp, openLiveScreen, openStaffSession, setUpOrderingRestaurant } from './helpers'

// One restaurant with a waiter login for the whole file (sign-ups are rate limited); one table per test.
test.describe.configure({ mode: 'serial' })
// Tests drive the customer, the waiter and the manager in separate browsers through Realtime and polling.
test.setTimeout(120_000)

let managerContext: BrowserContext
let manager: Page
let waiterContext: BrowserContext
let waiter: Page
let tables: string[]

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  tables = await setUpOrderingRestaurant(manager, 'Help Cafe', 3)
  ;({ context: waiterContext, page: waiter } = await openStaffSession(browser, manager, 'Wasi Waiter', 'waiter'))
})

test.afterAll(async () => {
  await waiterContext.close()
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

test('a waiter goes on shift from the header', async () => {
  await waiter.goto('/app/live')
  const shift = waiter.getByRole('banner').getByRole('button', { name: 'On shift', exact: true })
  const calls = waiter.getByRole('region', { name: 'Help calls' })
  await expect(shift).toHaveAttribute('aria-pressed', 'false')
  await expect(calls).toContainText('You are off shift')

  await shift.click()
  await expect(shift).toHaveAttribute('aria-pressed', 'true')
  await waiter.reload()
  await expect(shift).toHaveAttribute('aria-pressed', 'true')
  await expect(calls).not.toContainText('You are off shift')

  // Only waiters have the switch.
  await manager.goto('/app/live')
  await expect(manager.getByRole('banner').getByRole('button', { name: 'On shift' })).toHaveCount(0)
})

test('a customer calls a waiter; the waiter takes the call and finishes it', async ({ page }) => {
  await openLiveScreen(waiter, '/app/live')
  await page.goto(tables[0])
  await callHelp(page, 'Call waiter')
  const status = page.getByRole('status', { name: 'Help requests' })
  await expect(status).toHaveText('Call waiter: Waiter notified')

  // Pushed by Realtime: no reload, well inside the 30 s fallback refresh.
  const call = waiter.getByRole('region', { name: 'Help calls' }).getByRole('article', { name: 'Table T1: Needs a waiter' })
  await expect(call).toBeVisible({ timeout: 15_000 })
  await call.getByRole('button', { name: "I'm on it" }).click()
  await expect(call).toContainText('You are on it')
  await expect(status).toHaveText('Call waiter: On the way', { timeout: 15_000 })

  // The manager sees who took it.
  await openLiveScreen(manager, '/app/live')
  await expect(manager.getByRole('article', { name: 'Table T1: Needs a waiter' })).toContainText('Wasi Waiter is on it')

  await call.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(call).toHaveCount(0)
  await expect(status).toHaveText('', { timeout: 15_000 })
})

test('a waiter on /app hears/sees an incoming call ring banner and picks it up', async ({ page }) => {
  await waiter.goto('/app')
  const ringer = waiter.getByRole('region', { name: 'Incoming call' })
  // Silence any lingering call from the first test so the new call rings on top.
  if (await ringer.isVisible()) {
    await ringer.getByRole('button', { name: 'Silence', exact: true }).click()
    await expect(ringer).toBeHidden()
  }

  await page.goto(tables[2])
  await callHelp(page, 'Water')
  const status = page.getByRole('status', { name: 'Help requests' })
  await expect(status).toHaveText('Water: Waiter notified')

  await expect(ringer).toBeVisible({ timeout: 15_000 })
  await expect(ringer).toContainText('Table T3: Wants water')
  await ringer.getByRole('button', { name: 'Pick up', exact: true }).click()
  await expect(ringer).toBeHidden()
  await expect(status).toHaveText('Water: On the way', { timeout: 15_000 })
})

test('waiters see how to install the app and turn on notifications; the app files are served', async () => {
  // Headless Chromium reports notifications as denied (and ignores grantPermissions), which would show the
  // "blocked" text instead of the button. Present the undecided state a real phone has; the button is never
  // clicked, so no permission is requested and no push service is contacted.
  await waiterContext.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { get: () => 'default' })
  })
  await waiter.goto('/app/live')
  const setup = waiter.getByRole('region', { name: 'Phone setup' })
  await expect(setup).toContainText('Add Servdeck to your home screen')
  // Enabled once the service worker is registered and no subscription exists yet. Not clicked: e2e never
  // grants notification permission or talks to a real push service.
  await expect(setup.getByRole('button', { name: 'Enable notifications' })).toBeEnabled()

  const manifest = await waiter.request.get('/manifest.webmanifest')
  expect(manifest.ok()).toBe(true)
  expect(await manifest.json()).toMatchObject({ name: 'Servdeck', start_url: '/app', display: 'standalone' })
  const worker = await waiter.request.get('/sw.js')
  expect(worker.headers()['cache-control']).toContain('no-cache')
  expect(await worker.text()).toContain("addEventListener('push'")
  const icon = await waiter.request.get('/icon-192.png')
  expect(icon.headers()['content-type']).toBe('image/png')
})
