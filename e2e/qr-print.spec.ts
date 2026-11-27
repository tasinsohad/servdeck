import { test, expect } from '@playwright/test'
import { signUpManager } from './helpers'

test('print page shows one QR card per active table with bilingual copy', async ({ page }) => {
  await signUpManager(page, 'Print Cafe')
  await page.goto('/app/tables')
  await page.getByLabel('Number of tables to add').fill('3')
  await page.getByRole('button', { name: 'Add tables' }).click()
  await expect(page.getByLabel('Label for T3')).toHaveValue('T3')
  const t1Href = await page.getByRole('link', { name: 'Open T1 customer page' }).getAttribute('href')
  await page.getByRole('button', { name: 'Disable T3' }).click()
  await expect(page.getByRole('button', { name: 'Enable T3' })).toBeVisible()

  await page.getByRole('link', { name: 'Print QR codes' }).click()
  await expect(page).toHaveURL(/\/app\/tables\/print$/)

  const cards = page.getByTestId('qr-card')
  await expect(cards).toHaveCount(2)
  const first = cards.first()
  await expect(first.getByRole('img', { name: 'QR code for T1', exact: true }).locator('svg')).toBeVisible()
  await expect(first.getByText('Print Cafe')).toBeVisible()
  await expect(first.getByText('T1', { exact: true })).toBeVisible()
  await expect(first.getByText('Scan to order')).toBeVisible()
  await expect(first.getByText('অর্ডার করতে স্ক্যান করুন')).toBeVisible()
  await expect(first.getByText(`http://localhost:3000${t1Href}`)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Print / Save as PDF' })).toBeVisible()
})
