import { test, expect } from '@playwright/test'
import { addTables, expectRowItem, rowAction, signUpManager } from './helpers'

test('print page shows one QR card per active table with English copy', async ({ page }) => {
  await signUpManager(page, 'Print Cafe')
  await page.goto('/app/tables')
  await addTables(page, 3)
  await expect(page.getByRole('cell', { name: 'T3', exact: true })).toBeVisible()
  const t1Href = await page.getByRole('link', { name: 'Open T1 customer page' }).getAttribute('href')
  await rowAction(page, page, 'T3', 'Disable T3')
  await expectRowItem(page, page, 'T3', 'Enable T3')

  await page.getByRole('link', { name: 'Print QR codes' }).click()
  await expect(page).toHaveURL(/\/app\/tables\/print$/)

  const cards = page.getByTestId('qr-card')
  await expect(cards).toHaveCount(3)
  await expect(cards.first().getByText('Takeaway', { exact: true })).toBeVisible()
  const first = cards.nth(1)
  await expect(first.getByRole('img', { name: 'QR code for T1', exact: true }).locator('svg')).toBeVisible()
  await expect(first.getByText('Print Cafe')).toBeVisible()
  await expect(first.getByText('T1', { exact: true })).toBeVisible()
  await expect(first.getByText('Scan to order')).toBeVisible()
  // The default card is English only; Bangla shows only when it is on offer and chosen in the designer.
  await expect(first.getByText('অর্ডার করতে স্ক্যান করুন')).toHaveCount(0)
  await expect(first.getByText(`${new URL(page.url()).origin}${t1Href}`)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Print / Save as PDF' })).toBeVisible()
})
