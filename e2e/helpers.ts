import { expect, type Page } from '@playwright/test'

export const PASSWORD = 'correct-horse-42'

export function uniqueEmail(prefix = 'manager'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`
}

export async function signUpManager(page: Page, restaurantName = 'Test Bistro') {
  const email = uniqueEmail()
  await page.goto('/signup')
  await page.getByLabel('Restaurant name').fill(restaurantName)
  await page.getByLabel('Your name').fill('Maya Manager')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create restaurant' }).click()
  await expect(page).toHaveURL(/\/app$/)
  return { email, restaurantName }
}

/** A random valid Bangladeshi mobile number in local format, e.g. 01712345678. */
export function uniqueBdMobile(): string {
  const operator = 3 + Math.floor(Math.random() * 7) // 3–9
  const rest = String(Math.floor(Math.random() * 1e8)).padStart(8, '0')
  return `01${operator}${rest}`
}

/** Adds a menu category from /app/menu (stays on /app/menu). */
export async function addCategory(page: Page, nameEn: string, nameBn = '') {
  await page.goto('/app/menu')
  const form = page.getByRole('form', { name: 'Add category' })
  await form.getByLabel('Name in English', { exact: true }).fill(nameEn)
  await form.getByLabel('Name in Bangla (optional)', { exact: true }).fill(nameBn)
  await form.getByRole('button', { name: 'Add category', exact: true }).click()
  await expect(form.getByRole('status')).toHaveText(`Added ${nameEn}`)
}

/** Adds a dish to a category from /app/menu (stays on /app/menu). Price is typed in taka, e.g. '250'. */
export async function addDish(
  page: Page,
  dish: { category: string; nameEn: string; nameBn?: string; price: string },
) {
  await page.goto('/app/menu')
  const form = page.getByRole('form', { name: 'Add dish' })
  await form.getByLabel('Category').selectOption({ label: dish.category })
  await form.getByLabel('Name in English', { exact: true }).fill(dish.nameEn)
  await form.getByLabel('Name in Bangla (optional)', { exact: true }).fill(dish.nameBn ?? '')
  await form.getByLabel('Price (৳)').fill(dish.price)
  await form.getByRole('button', { name: 'Add dish', exact: true }).click()
  await expect(form.getByRole('status')).toHaveText(`Added ${dish.nameEn}`)
}
