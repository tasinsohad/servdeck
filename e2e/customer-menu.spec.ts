import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { addCategory, addDish, addFirstTable, addOption, addOptionGroup, signUpManager } from './helpers'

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
  await manager.getByRole('button', { name: 'Mark Fish Curry unavailable', exact: true }).click()
  await expect(manager.getByRole('button', { name: 'Mark Fish Curry available', exact: true })).toBeVisible()

  await manager.getByRole('link', { name: 'Edit Chicken Biryani', exact: true }).click()
  await addOptionGroup(manager, { nameEn: 'Size', nameBn: 'সাইজ', min: 1, max: 1 })
  await addOption(manager, 'Size', { nameEn: 'Regular', nameBn: 'রেগুলার', price: '0' })
  await addOption(manager, 'Size', { nameEn: 'Large', nameBn: 'বড়', price: '50' })
  await addOptionGroup(manager, { nameEn: 'Extras', nameBn: 'অতিরিক্ত', min: 0, max: 2 })
  await addOption(manager, 'Extras', { nameEn: 'Raita', nameBn: 'রায়তা', price: '20' })
  await addOption(manager, 'Extras', { nameEn: 'Boiled egg', nameBn: 'সেদ্ধ ডিম', price: '30' })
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

test('menu follows the phone language and the EN/বাংলা toggle', async ({ browser }) => {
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
