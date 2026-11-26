import { test, expect } from '@playwright/test'
import { signUpManager } from './helpers'

const WAIT = 'Default wait time (minutes)'
const CONFIRM = "Waiter confirms a new table's first order"

test('manager updates restaurant settings', async ({ page }) => {
  await signUpManager(page, 'Old Name')
  await page.getByRole('banner').getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page.getByLabel(WAIT)).toHaveValue('20')

  await page.getByLabel('Restaurant name').fill('New Name')
  await page.getByLabel(WAIT).fill('25')
  await page.getByLabel(CONFIRM).check()
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect(page.locator('form').getByRole('status')).toHaveText('Settings saved')

  await page.reload()
  await expect(page.getByLabel('Restaurant name')).toHaveValue('New Name')
  await expect(page.getByLabel(WAIT)).toHaveValue('25')
  await expect(page.getByLabel(CONFIRM)).toBeChecked()
  await expect(page.getByRole('banner').getByText('New Name')).toBeVisible()
})

test('settings reject an out-of-range wait time and keep what was typed', async ({ page }) => {
  await signUpManager(page)
  await page.goto('/app/settings')
  await page.getByLabel('Restaurant name').fill('Kept Name')
  await page.getByLabel(WAIT).fill('0')
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect(page.locator('form').getByRole('alert')).toHaveText('Wait time must be 1–180 whole minutes')
  await expect(page.getByLabel(WAIT)).toHaveValue('0')
  await expect(page.getByLabel('Restaurant name')).toHaveValue('Kept Name')
})
