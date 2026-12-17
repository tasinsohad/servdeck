import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { BANGLA, addCategory, addDish, addFirstTable, addOption, addOptionGroup, signUpManager } from './helpers'

// One restaurant for the whole file (fewer sign-ups); tests run in order and share the manager's tab.
test.describe.configure({ mode: 'serial' })

let managerContext: BrowserContext
let manager: Page
let menuHref: string

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  await signUpManager(manager, 'Spice Garden')
  menuHref = await addFirstTable(manager)

  await addCategory(manager, 'Mains', 'প্রধান খাবার')
  await addCategory(manager, 'Drinks', 'পানীয়')
  await addCategory(manager, 'Desserts') // stays empty: hidden from customers
  await addDish(manager, { category: 'Mains', nameEn: 'Chicken Biryani', nameBn: 'চিকেন বিরিয়ানি', price: '250' })
  await addDish(manager, { category: 'Mains', nameEn: 'Fish Curry', nameBn: 'মাছের ঝোল', price: '180' })
  await addDish(manager, { category: 'Drinks', nameEn: 'Mango Lassi', price: '120' }) // no Bangla name
  await manager.getByRole('button', { name: 'Mark unavailable: Fish Curry', exact: true }).click()
  await expect(manager.getByRole('button', { name: 'Mark available: Fish Curry', exact: true })).toBeVisible()

  await manager.getByRole('link', { name: 'Edit Chicken Biryani', exact: true }).click()
  await addOptionGroup(manager, { nameEn: 'Size', nameBn: 'সাইজ', min: 1, max: 1 })
  await addOption(manager, 'Size', { nameEn: 'Regular', nameBn: 'রেগুলার', price: '0' })
  await addOption(manager, 'Size', { nameEn: 'Large', nameBn: 'বড়', price: '50' })
  await addOptionGroup(manager, { nameEn: 'Extras', nameBn: 'অতিরিক্ত', min: 0, max: 2 })
  await addOption(manager, 'Extras', { nameEn: 'Raita', nameBn: 'রায়তা', price: '20' })
  await addOption(manager, 'Extras', { nameEn: 'Boiled egg', nameBn: 'সেদ্ধ ডিম', price: '30' })
  await addOptionGroup(manager, { nameEn: 'Spice level', nameBn: 'ঝাল', min: 0, max: 1 }) // no options: never shown
})

test.afterAll(async () => {
  await managerContext.close()
})

test('customer sees the restaurant menu', async ({ page }) => {
  await page.goto(menuHref)
  await expect(page.getByRole('heading', { level: 1, name: 'Spice Garden' })).toBeVisible()
  await expect(page.getByText('Table T1')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Menu sections' }).getByRole('link')).toHaveText(['Mains', 'Drinks'])

  const biryani = page.getByRole('article', { name: 'Chicken Biryani', exact: true })
  await expect(biryani).toContainText('৳ 250')
  await expect(page.getByRole('article', { name: 'Mango Lassi', exact: true })).toContainText('৳ 120')
  await expect(page.getByRole('article', { name: 'Fish Curry', exact: true })).toContainText('Unavailable today')
})

test('without Bangla on offer a Bangla phone still gets the English menu, with no language toggle', async ({ browser }) => {
  test.skip(BANGLA, 'Bangla is on offer')
  const context = await browser.newContext({ locale: 'bn-BD' })
  await context.addCookies([{ name: 'lang', value: 'bn', url: `http://localhost:${process.env.E2E_PORT ?? '3000'}` }])
  const page = await context.newPage()
  await page.goto(menuHref)
  await expect(page.getByRole('navigation', { name: 'Menu sections' }).getByRole('link')).toHaveText(['Mains', 'Drinks'])
  await expect(page.getByRole('article', { name: 'Chicken Biryani', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'বাংলা', exact: true })).toHaveCount(0)
  // Bangla letters, leaving out the taka sign (৳, U+09F3), which the English menu uses for prices.
  await expect(page.getByText(/[\u0980-\u09F2\u09F4-\u09FF]/)).toHaveCount(0)
  await context.close()
})

test('menu follows the phone language and the EN/বাংলা toggle', async ({ browser }) => {
  test.skip(!BANGLA, 'Bangla is not on offer (NEXT_PUBLIC_BANGLA, src/lib/languages.ts)')
  const context = await browser.newContext({ locale: 'bn-BD' })
  const page = await context.newPage()
  await page.goto(menuHref)

  await expect(page.getByRole('navigation', { name: 'মেনুর বিভাগ' }).getByRole('link')).toHaveText(['প্রধান খাবার', 'পানীয়'])
  await expect(page.getByText('টেবিল T1')).toBeVisible()
  await expect(page.getByRole('article', { name: 'চিকেন বিরিয়ানি', exact: true })).toContainText('৳ 250')
  await expect(page.getByRole('article', { name: 'মাছের ঝোল', exact: true })).toContainText('আজ পাওয়া যাচ্ছে না')
  // no Bangla name: falls back to English
  await expect(page.getByRole('article', { name: 'Mango Lassi', exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'EN', exact: true }).click()
  await expect(page.getByRole('article', { name: 'Chicken Biryani', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'EN', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  // the cookie now wins over the phone's language
  await expect(page.getByRole('article', { name: 'Chicken Biryani', exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'বাংলা', exact: true }).click()
  await expect(page.getByRole('article', { name: 'চিকেন বিরিয়ানি', exact: true })).toBeVisible()
  await context.close()
})

test('the dish sheet enforces required options and the cart survives a reload', async ({ page }) => {
  await page.goto(menuHref)
  await page.getByRole('button', { name: 'Add Chicken Biryani', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Chicken Biryani' })
  const addButton = sheet.getByRole('button', { name: /^Add to cart/ })
  await expect(addButton).toHaveText('Add to cart · ৳ 250')

  await addButton.click()
  await expect(sheet.getByRole('alert')).toHaveText('Choose an option for Size')

  await sheet.getByRole('radio', { name: 'Large', exact: true }).check()
  await sheet.getByRole('checkbox', { name: 'Raita', exact: true }).check()
  await sheet.getByRole('button', { name: 'Increase quantity' }).click()
  await sheet.getByLabel('Note for the kitchen (optional)').fill('no onions')
  await expect(addButton).toHaveText('Add to cart · ৳ 640')
  await addButton.click()
  await expect(sheet).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Added to cart' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Added to cart' })).toHaveCount(0, { timeout: 6_000 })

  const viewCart = page.getByRole('button', { name: /^View cart/ })
  await expect(viewCart).toHaveText('View cart · 2 items · ৳ 640')
  await page.reload()
  await expect(viewCart).toHaveText('View cart · 2 items · ৳ 640')

  await viewCart.click()
  const cart = page.getByRole('dialog', { name: 'Your cart' })
  const line = cart.getByRole('listitem', { name: 'Chicken Biryani', exact: true })
  await expect(line).toContainText('Large, Raita')
  await expect(line).toContainText('Note: no onions')
  await expect(line).toContainText('৳ 640')
  await cart.getByRole('button', { name: 'Decrease Chicken Biryani', exact: true }).click()
  await expect(line).toContainText('৳ 320')
  await expect(cart).toContainText('Total')
  await expect(cart.getByRole('button', { name: 'Place order', exact: true })).toBeEnabled()

  await cart.getByRole('button', { name: 'Remove Chicken Biryani', exact: true }).click()
  await expect(cart.getByText('Your cart is empty.')).toBeVisible()
  // the focused Remove button is gone: focus stays inside the dialog
  await expect(cart.getByRole('button', { name: 'Close', exact: true })).toBeFocused()
})

test('unavailable dishes cannot be added and drop out of a stored cart', async ({ page }) => {
  await page.goto(menuHref)
  // greyed out by colour, not by fading the whole card (its text keeps full contrast)
  await expect(page.getByRole('article', { name: 'Fish Curry', exact: true })).toHaveCSS('opacity', '1')
  await expect(page.getByRole('button', { name: 'Add Fish Curry', exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: 'Add Mango Lassi', exact: true }).click()
  await page.getByRole('dialog', { name: 'Mango Lassi' }).getByRole('button', { name: /^Add to cart/ }).click()
  await expect(page.getByRole('button', { name: /^View cart/ })).toHaveText('View cart · 1 item · ৳ 120')

  await manager.goto('/app/menu')
  await manager.getByRole('button', { name: 'Mark unavailable: Mango Lassi', exact: true }).click()
  await expect(manager.getByRole('button', { name: 'Mark available: Mango Lassi', exact: true })).toBeVisible()

  await page.reload()
  await expect(
    page.getByRole('status').filter({ hasText: 'Some items were removed from your cart because the menu changed.' }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: /^View cart/ })).toHaveCount(0)
  await expect(page.getByRole('article', { name: 'Mango Lassi', exact: true })).toContainText('Unavailable today')
  await expect(page.getByRole('button', { name: 'Add Mango Lassi', exact: true })).toHaveCount(0)

  await manager.getByRole('button', { name: 'Mark available: Mango Lassi', exact: true }).click()
  await expect(manager.getByRole('button', { name: 'Mark unavailable: Mango Lassi', exact: true })).toBeVisible()
})

test('the dish sheet is a real modal: focus moves in, the page stays put, Escape closes and focus returns', async ({ page }) => {
  await page.goto(menuHref)
  const addDish = page.getByRole('button', { name: 'Add Chicken Biryani', exact: true })
  await addDish.click()
  const sheet = page.getByRole('dialog', { name: 'Chicken Biryani' })
  await expect(sheet).toBeVisible()
  await expect(sheet.locator(':focus')).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('hidden')

  // a stray tap on the backdrop keeps what was picked
  await sheet.getByRole('radio', { name: 'Large', exact: true }).check()
  await page.mouse.click(5, 5)
  await expect(sheet).toBeVisible()
  await expect(sheet.getByRole('radio', { name: 'Large', exact: true })).toBeChecked()

  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(addDish).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('')
})

test('the dish sheet works in Bangla', async ({ browser }) => {
  test.skip(!BANGLA, 'Bangla is not on offer (NEXT_PUBLIC_BANGLA, src/lib/languages.ts)')
  const context = await browser.newContext({ locale: 'bn-BD' })
  const page = await context.newPage()
  await page.goto(menuHref)
  await page.getByRole('button', { name: 'চিকেন বিরিয়ানি যোগ করুন', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'চিকেন বিরিয়ানি' })
  const size = sheet.getByRole('group', { name: /^সাইজ/ })
  await expect(size).toContainText('আবশ্যক · 1টি বেছে নিন')
  await expect(sheet.getByRole('group', { name: /^অতিরিক্ত/ })).toContainText('ঐচ্ছিক · সর্বোচ্চ 2টি')
  await expect(sheet.getByRole('group', { name: /^ঝাল/ })).toHaveCount(0) // a group without options is left out

  const addButton = sheet.getByRole('button', { name: /^কার্টে যোগ করুন/ })
  await expect(addButton).toHaveText('কার্টে যোগ করুন · ৳ 250')
  await addButton.click()
  await expect(sheet.getByRole('alert')).toHaveText('সাইজ: একটি বেছে নিন')
  await size.getByRole('radio', { name: 'বড়', exact: true }).check()
  await sheet.getByRole('checkbox', { name: 'রায়তা', exact: true }).check()
  await expect(addButton).toHaveText('কার্টে যোগ করুন · ৳ 320')
  await sheet.getByLabel('রান্নাঘরের জন্য নোট (ঐচ্ছিক)').fill('কম ঝাল')
  await addButton.click()
  await expect(page.getByRole('status').filter({ hasText: 'কার্টে যোগ হয়েছে' })).toBeVisible()

  const viewCart = page.getByRole('button', { name: /^কার্ট দেখুন/ })
  await expect(viewCart).toHaveText('কার্ট দেখুন · 1টি আইটেম · ৳ 320')
  await viewCart.click()
  const cart = page.getByRole('dialog', { name: 'আপনার কার্ট' })
  const line = cart.getByRole('listitem', { name: 'চিকেন বিরিয়ানি', exact: true })
  await expect(line).toContainText('বড়, রায়তা')
  await expect(line).toContainText('নোট: কম ঝাল')
  await expect(cart.getByRole('button', { name: 'অর্ডার দিন', exact: true })).toBeEnabled()
  await context.close()
})

test('pausing ordering keeps the menu visible but disables adding', async ({ page }) => {
  await manager.goto('/app/settings')
  const settings = manager.getByRole('form', { name: 'Restaurant settings' })
  await settings.getByLabel('Pause ordering (menu stays visible)').check()
  await settings.getByRole('button', { name: 'Save settings' }).click()
  await expect(settings.getByRole('status')).toHaveText('Settings saved')

  await page.goto(menuHref)
  await expect(page.getByRole('status').filter({ hasText: 'Ordering is paused right now' })).toBeVisible()
  await expect(page.getByRole('article', { name: 'Chicken Biryani', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add Chicken Biryani', exact: true })).toBeDisabled()
})
