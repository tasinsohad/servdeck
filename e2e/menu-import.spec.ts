import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { TINY_PNG, addCategory, signUpManager } from './helpers'
import { setPlatformAiImport, setRestaurantAiImport } from './admin-helpers'

// AI menu import with the canned reader (SERVDECK_FAKE_AI=1, set by playwright.config.ts for the dev server it
// starts). No real AI provider is ever called from tests. One restaurant for the whole file. Servdeck's platform
// switch is global on the shared dev database (default off): this spec turns it on and puts it back off.
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

const NAME = `Import Cafe ${Date.now()}`
const DISABLED = 'AI menu import is turned off for now. Add dishes by hand, or contact Servdeck support to turn it on.'
let managerContext: BrowserContext
let manager: Page

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000)
  await setPlatformAiImport(true)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  await signUpManager(manager, NAME)
  // New restaurants copy the platform defaults (Plan 6); pin the two this spec relies on.
  await setRestaurantAiImport(NAME, { enabled: true, perMonth: 5 })
  await addCategory(manager, 'Drinks', 'পানীয়')
})

test.afterAll(async () => {
  await setPlatformAiImport(false)
  await managerContext?.close()
})

test('a manager imports a menu from a photo and reviews what was read', async () => {
  await manager.goto('/app/menu')
  await manager.getByRole('link', { name: 'Import from photo', exact: true }).click()
  await expect(manager).toHaveURL(/\/app\/menu\/import$/)
  // Never run this spec against a real reader.
  await expect(manager.locator('[data-ai-mode]')).toHaveAttribute('data-ai-mode', 'fake')
  await expect(manager.getByText('0 of 5 imports used this month')).toBeVisible()

  const upload = manager.getByRole('form', { name: 'Upload menu photos' })
  await upload
    .getByLabel('Menu photos')
    .setInputFiles([{ name: 'menu-page-1.png', mimeType: 'image/png', buffer: TINY_PNG }])
  await upload.getByRole('button', { name: 'Read my menu', exact: true }).click()

  await expect(manager).toHaveURL(/\/app\/menu\/import\/[0-9a-f-]{36}$/)
  await expect(manager.getByRole('region', { name: 'Import progress' }).getByRole('status')).toHaveText(
    'Reading your menu…',
  )
  await expect(manager.getByRole('heading', { name: 'Check your menu', level: 1 })).toBeVisible({ timeout: 30_000 })
  await expect(manager.getByText('4 dishes in 2 categories')).toBeVisible()
  await expect(manager.getByRole('region', { name: 'Notes from the menu reader' })).toContainText(
    'The bottom of the photo is folded: check the Morog Polao price.',
  )
})

test("Servdeck's platform switch hides Import from photo while it is off", async () => {
  await setPlatformAiImport(false)
  await manager.goto('/app/menu')
  await expect(manager.getByRole('heading', { name: 'Menu', level: 1 })).toBeVisible()
  await expect(manager.getByRole('link', { name: 'Import from photo' })).toHaveCount(0)
  await setPlatformAiImport(true)
  await manager.reload()
  await expect(manager.getByRole('link', { name: 'Import from photo', exact: true })).toBeVisible()
})

test('turning AI import off for the restaurant hides it', async () => {
  await setRestaurantAiImport(NAME, { enabled: false })
  await manager.goto('/app/menu')
  await expect(manager.getByRole('heading', { name: 'Menu', level: 1 })).toBeVisible()
  await expect(manager.getByRole('link', { name: 'Import from photo' })).toHaveCount(0)
  await manager.goto('/app/menu/import')
  await expect(manager.getByText(DISABLED)).toBeVisible()
  await expect(manager.getByRole('form', { name: 'Upload menu photos' })).toHaveCount(0)
})

test('the monthly limit stops a new import', async () => {
  await setRestaurantAiImport(NAME, { enabled: true, perMonth: 1 })
  await manager.goto('/app/menu/import')
  await expect(
    manager.getByText(
      "Your plan allows 1 AI menu import a month, and this month's are used up. Add dishes by hand, or contact Servdeck support for more.",
    ),
  ).toBeVisible()
  await expect(manager.getByRole('form', { name: 'Upload menu photos' })).toHaveCount(0)
  // The header row and the one import made above.
  await expect(manager.getByRole('table', { name: 'Recent imports' }).getByRole('row')).toHaveCount(2)
})
