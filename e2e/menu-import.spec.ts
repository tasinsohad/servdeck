import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { BANGLA, TINY_PNG, addCategory, openAddDish, signUpManager } from './helpers'
import { readAiSettings, setPlatformAiImport, setRestaurantAiImport } from './admin-helpers'

// AI menu import with the canned reader (SERVDECK_FAKE_AI=1, set by playwright.config.ts for the dev server it
// starts). No real AI provider is ever called from tests. One restaurant for the whole file. Servdeck's platform
// switch is global on the shared dev database (default off): this spec turns it on and puts back what it found.
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

const NAME = `Import Cafe ${Date.now()}`
const DISABLED = 'AI menu import is turned off for now. Add dishes by hand, or contact Servdeck support to turn it on.'
let managerContext: BrowserContext
let manager: Page
/** The platform switch as this spec found it (restored in afterAll). */
let platformWasOn: boolean | null = null

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000)
  platformWasOn = (await readAiSettings()).enabled
  await setPlatformAiImport(true)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  await signUpManager(manager, NAME)
  // New restaurants copy the platform defaults (Plan 6); pin the two this spec relies on.
  await setRestaurantAiImport(NAME, { enabled: true, perMonth: 5 })
  await addCategory(manager, 'Drinks', 'পানীয়')
})

test.afterAll(async () => {
  if (platformWasOn !== null) await setPlatformAiImport(platformWasOn)
  await managerContext?.close()
})

test('a manager imports a menu from a photo, fixes the flagged prices and adds it to the menu', async () => {
  await manager.goto('/app/menu')
  await manager.getByRole('link', { name: 'Import from photo', exact: true }).click()
  await expect(manager).toHaveURL(/\/app\/menu\/import$/)
  // Never run this spec against a real reader.
  await expect(manager.locator('[data-ai-mode]')).toHaveAttribute('data-ai-mode', 'fake')
  await expect(manager.getByText('0 of 5 imports used this month')).toBeVisible()

  const upload = manager.getByRole('form', { name: 'Upload menu photos' })
  // The button to go ahead appears once there is a photo to check.
  await expect(upload.getByRole('button', { name: 'Read my menu', exact: true })).toHaveCount(0)
  const photo = { name: 'menu-page-1.png', mimeType: 'image/png', buffer: TINY_PNG }
  await upload.getByLabel('Menu photos').setInputFiles([photo])
  await expect(upload.getByRole('img', { name: 'Menu page 1' })).toBeVisible()
  await expect(upload.getByText('1 photo ready')).toBeVisible()
  // A page can be removed and another added before reading.
  await upload.getByLabel('Add another page').setInputFiles([{ ...photo, name: 'menu-page-2.png' }])
  await expect(upload.getByText('2 photos ready')).toBeVisible()
  await upload.getByRole('button', { name: 'Remove page 2' }).click()
  await expect(upload.getByText('1 photo ready')).toBeVisible()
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

  // Two prices need a person before anything can be added.
  const add = manager.getByRole('region', { name: 'Add to menu' })
  await expect(add.getByText('2 prices need checking')).toBeVisible()
  await expect(add.getByRole('button', { name: 'Add to menu', exact: true })).toBeDisabled()

  // What was read clearly is filled in; text the reader wrote itself is marked.
  const kacchi = manager.getByRole('article', { name: 'Dish Kacchi Biryani' })
  await expect(kacchi.getByLabel('Price (৳)', { exact: true })).toHaveValue('350')
  if (BANGLA) await expect(kacchi.getByLabel('Name in Bangla', { exact: true })).toHaveValue('কাচ্চি বিরিয়ানি')
  await expect(kacchi.getByText('Auto-translated').first()).toBeVisible()
  const size = kacchi.getByRole('group', { name: 'Option group Size' })
  await expect(
    size.getByRole('group', { name: 'Option Full' }).getByLabel('Extra price (৳)', { exact: true }),
  ).toHaveValue('300')

  // The unreadable price is empty and must be typed; the unsure one is confirmed.
  const polao = manager.getByRole('article', { name: 'Dish Morog Polao' })
  await expect(polao.getByLabel('Price (৳)', { exact: true })).toHaveValue('')
  await expect(polao.getByText('Enter the price of Morog Polao')).toBeVisible()
  await polao.getByLabel('Price (৳)', { exact: true }).fill('220')
  await expect(polao.getByText('Enter the price of Morog Polao')).toHaveCount(0)

  // Drinks merges into the restaurant's own Drinks category by default.
  const drinks = manager.getByRole('region', { name: 'Imported category Drinks' })
  await expect(drinks.getByLabel('Add to')).toHaveValue(/^[0-9a-f-]{36}$/)
  await drinks.getByRole('button', { name: 'Price is right: Lemon Mint', exact: true }).click()

  await expect(add.getByText('4 dishes are ready to add. Imported dishes go on the menu as available. Add a photo to any dish above, or later from its Edit page.')).toBeVisible()

  // A dish photo can be picked here; it is saved with the dish once it exists.
  await kacchi.getByLabel('Dish photo (optional)').setInputFiles({ name: 'kacchi.png', mimeType: 'image/png', buffer: TINY_PNG })
  await expect(kacchi.getByRole('img', { name: 'Chosen photo: kacchi.png' })).toBeVisible()
  await expect(add.getByText('1 dish photo is saved with the dishes.')).toBeVisible()
  await add.getByRole('button', { name: 'Add to menu', exact: true }).click()
  await expect(manager.getByText('Added 4 dishes to your menu.')).toBeVisible()

  await manager.getByRole('link', { name: 'Open the menu', exact: true }).click()
  await expect(manager).toHaveURL(/\/app\/menu$/)
  const biryani = manager.getByRole('region', { name: 'Category Biryani', exact: true })
  const kacchiRow = biryani.getByRole('row', { name: /Kacchi Biryani/ })
  await expect(kacchiRow).toContainText('৳ 350')
  await expect(kacchiRow).toContainText('Half, Full +৳ 300')
  await expect(kacchiRow).toContainText('Available today')
  await expect(kacchiRow.locator('img')).toHaveCount(1)
  await expect(biryani.getByRole('row', { name: /Morog Polao/ }).locator('img')).toHaveCount(0)
  await expect(biryani.getByRole('row', { name: /Morog Polao/ })).toContainText('৳ 220')
  const menuDrinks = manager.getByRole('region', { name: 'Category Drinks', exact: true })
  await expect(menuDrinks).toHaveCount(1)
  await expect(menuDrinks.getByRole('rowheader')).toHaveText(['Borhani', 'Lemon Mint'])
})

test("with Servdeck's platform switch off, Import from photo is still there and says it is off", async () => {
  await setPlatformAiImport(false)
  await manager.goto('/app/menu')
  await manager.getByRole('link', { name: 'Import from photo', exact: true }).click()
  await expect(manager).toHaveURL(/\/app\/menu\/import$/)
  await expect(manager.getByText(DISABLED)).toBeVisible()
  await expect(manager.getByRole('form', { name: 'Upload menu photos' })).toHaveCount(0)
  await setPlatformAiImport(true)
  await manager.reload()
  await expect(manager.getByRole('form', { name: 'Upload menu photos' })).toBeVisible()
})

test('Add dish points to Import from photo', async () => {
  await manager.goto('/app/menu')
  const form = await openAddDish(manager)
  await form.getByRole('link', { name: 'Import it from a photo' }).click()
  await expect(manager).toHaveURL(/\/app\/menu\/import$/)
})

test('turning AI import off for the restaurant stops imports', async () => {
  await setRestaurantAiImport(NAME, { enabled: false })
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
