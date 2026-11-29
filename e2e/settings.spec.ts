import { test, expect } from '@playwright/test'
import { TINY_PNG, addFirstTable, signUpManager } from './helpers'

const WAIT = 'Default wait time (minutes)'
const CONFIRM = "Waiter confirms a new table's first order"

test('manager updates restaurant settings', async ({ page }) => {
  await signUpManager(page, 'Old Name')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page.getByLabel(WAIT)).toHaveValue('20')

  await page.getByLabel('Restaurant name').fill('New Name')
  await page.getByLabel(WAIT).fill('25')
  await page.getByLabel(CONFIRM).check()
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect(page.getByRole('form', { name: 'Restaurant settings' }).getByRole('status')).toHaveText('Settings saved')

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
  await expect(page.getByRole('form', { name: 'Restaurant settings' }).getByRole('alert')).toHaveText('Wait time must be 1–180 whole minutes')
  await expect(page.getByLabel(WAIT)).toHaveValue('0')
  await expect(page.getByLabel('Restaurant name')).toHaveValue('Kept Name')
})

test('manager uploads a logo for the staff app, QR cards and customer menu, then removes it', async ({ page }) => {
  await signUpManager(page, 'Logo Cafe')
  const href = await addFirstTable(page)

  await page.goto('/app/settings')
  const logo = page.getByRole('region', { name: 'Logo', exact: true })
  await expect(logo.getByText('No logo yet.')).toBeVisible()
  await logo.getByLabel('Logo image').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: TINY_PNG })
  await logo.getByRole('button', { name: 'Upload logo' }).click()
  await expect(logo.getByRole('status')).toHaveText('Logo saved')
  await expect(page.getByRole('banner').getByRole('img', { name: 'Logo Cafe logo' })).toBeVisible()

  await page.goto('/app/tables/print')
  await expect(page.getByTestId('qr-card').first().getByRole('img', { name: 'Logo Cafe logo' })).toBeVisible()

  await page.goto(href)
  await expect(page.getByRole('img', { name: 'Logo Cafe logo' })).toBeVisible()

  await page.goto('/app/settings')
  page.once('dialog', (dialog) => dialog.accept())
  await logo.getByRole('button', { name: 'Remove logo' }).click()
  await expect(logo.getByText('No logo yet.')).toBeVisible()
  await expect(page.getByRole('banner').getByRole('img')).toHaveCount(0)
})

test('manager sets VAT, service charge and bill details; a missing rate is refused', async ({ page }) => {
  await signUpManager(page)
  await page.goto('/app/settings')
  const bill = page.getByRole('form', { name: 'Bill and tax settings' })

  await bill.getByLabel('Charge VAT').check()
  await bill.getByRole('button', { name: 'Save bill settings' }).click()
  await expect(bill.getByRole('alert')).toHaveText('Enter a rate like 5 or 7.5 (up to 30 %)')

  await bill.getByLabel('VAT rate (%)').fill('7.5')
  await bill.getByLabel('Menu prices include VAT').check()
  await bill.getByLabel('Charge a service charge').check()
  await bill.getByLabel('Service charge rate (%)').fill('10')
  await bill.getByLabel('Address').fill('House 1, Road 2, Dhaka')
  await bill.getByLabel('BIN (VAT registration number)').fill('000123456-0101')
  await bill.getByLabel('Footer message').fill('Thank you!')
  await bill.getByRole('button', { name: 'Save bill settings' }).click()
  await expect(bill.getByRole('status')).toHaveText('Bill settings saved')

  await page.reload()
  await expect(bill.getByLabel('Charge VAT')).toBeChecked()
  await expect(bill.getByLabel('VAT rate (%)')).toHaveValue('7.5')
  await expect(bill.getByLabel('Menu prices include VAT')).toBeChecked()
  await expect(bill.getByLabel('Service charge rate (%)')).toHaveValue('10')
  await expect(bill.getByLabel('Address')).toHaveValue('House 1, Road 2, Dhaka')
  await expect(bill.getByLabel('Footer message')).toHaveValue('Thank you!')
})

test('manager adds bKash with a QR code; the last method cannot be switched off', async ({ page }) => {
  await signUpManager(page, 'Pay Cafe')
  await page.goto('/app/settings')
  const cash = page.getByRole('form', { name: 'Payment method: Cash' })
  await expect(cash.getByRole('checkbox', { name: 'On' })).toBeChecked()
  await expect(page.getByRole('form', { name: 'Payment method: bKash' }).getByRole('checkbox', { name: 'On' })).not.toBeChecked()

  await cash.getByRole('checkbox', { name: 'On' }).uncheck()
  await cash.getByRole('button', { name: 'Save' }).click()
  await expect(cash.getByRole('alert')).toHaveText('Keep at least one payment method on')

  const bkash = page.getByRole('form', { name: 'Payment method: bKash' })
  await bkash.getByRole('checkbox', { name: 'On' }).check()
  await bkash.getByLabel('Account number').fill('017 1234 5678')
  await bkash.getByLabel('Account type').selectOption('merchant')
  await bkash.getByLabel('QR code image').setInputFiles({ name: 'qr.png', mimeType: 'image/png', buffer: TINY_PNG })
  await bkash.getByRole('button', { name: 'Save' }).click()
  await expect(bkash.getByRole('status')).toHaveText('Payment method saved')

  await page.reload()
  const saved = page.getByRole('form', { name: 'Payment method: bKash' })
  await expect(saved.getByRole('checkbox', { name: 'On' })).toBeChecked()
  await expect(saved.getByLabel('Account number')).toHaveValue('017 1234 5678')
  await expect(saved.getByLabel('Account type')).toHaveValue('merchant')
  await expect(saved.getByRole('img', { name: 'bKash QR code' })).toBeVisible()

  // With bKash on, cash may go off.
  const cashAgain = page.getByRole('form', { name: 'Payment method: Cash' })
  await cashAgain.getByRole('checkbox', { name: 'On' }).uncheck()
  await cashAgain.getByRole('button', { name: 'Save' }).click()
  await expect(cashAgain.getByRole('status')).toHaveText('Payment method saved')

  // Letters in the number are refused.
  await saved.getByLabel('Account number').fill('abc')
  await saved.getByRole('button', { name: 'Save' }).click()
  await expect(saved.getByRole('alert')).toHaveText('Enter a phone number with digits only (up to 20 characters)')
})
