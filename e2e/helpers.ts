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
