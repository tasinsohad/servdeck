import { test, expect, type Page } from '@playwright/test'
import { signUpManager, uniqueBdMobile } from './helpers'

const NEW_PASSWORD = 'my-own-password-1'

async function createStaff(page: Page, name: string, role: 'waiter' | 'kitchen' | 'manager') {
  const mobile = uniqueBdMobile()
  await page.goto('/app/staff')
  await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByLabel('Mobile number').fill(mobile)
  await page.getByLabel('Role').selectOption(role)
  await page.getByRole('button', { name: 'Create account' }).click()
  const tempPassword = await page.getByLabel('Temporary password', { exact: true }).inputValue()
  expect(tempPassword).toMatch(/^[A-Za-z0-9]{10}$/)
  await expect(page.getByRole('cell', { name, exact: true })).toBeVisible()
  return { mobile, tempPassword }
}

async function logIn(page: Page, identifier: string, password: string) {
  await page.goto('/login')
  await page.getByLabel('Email or mobile number').fill(identifier)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Log in' }).click()
}

test('manager creates a waiter; the waiter logs in by mobile number and sets a password', async ({ page, browser }) => {
  await signUpManager(page, 'Staff Cafe')
  const { mobile, tempPassword } = await createStaff(page, 'Wasi Waiter', 'waiter')
  await expect(page.getByRole('row', { name: /Wasi Waiter/ })).toContainText('Waiting for first login')

  const context = await browser.newContext()
  const waiter = await context.newPage()
  // Typed in international format with spaces/dashes: must still match
  await logIn(waiter, `+88 ${mobile.slice(0, 5)}-${mobile.slice(5)}`, tempPassword)
  await expect(waiter.getByRole('heading', { name: 'Set your password' })).toBeVisible()
  await expect(waiter.getByRole('link', { name: 'Home' })).toHaveCount(0)

  await waiter.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD)
  await waiter.getByLabel('Confirm new password').fill(NEW_PASSWORD)
  await waiter.getByRole('button', { name: 'Save password' }).click()
  await expect(waiter.getByRole('banner').getByText('Wasi Waiter · waiter')).toBeVisible()
  await expect(waiter.getByRole('link', { name: 'Tables' })).toHaveCount(0)
  await waiter.goto('/app/tables')
  await expect(waiter).toHaveURL(/\/app$/)

  await waiter.getByRole('button', { name: 'Log out' }).click()
  await logIn(waiter, mobile, NEW_PASSWORD)
  await expect(waiter).toHaveURL(/\/app$/)
  await expect(waiter.getByRole('banner').getByText('Wasi Waiter · waiter')).toBeVisible()

  await page.reload()
  await expect(page.getByRole('row', { name: /Wasi Waiter/ })).toContainText('Active')
  await page.getByRole('button', { name: 'Deactivate Wasi Waiter' }).click()
  await expect(page.getByRole('button', { name: 'Reactivate Wasi Waiter' })).toBeVisible()
  await waiter.goto('/app')
  await expect(waiter).toHaveURL(/\/login\?error=no-access$/)

  await context.close()
})

test('rejects an invalid or already-registered mobile number', async ({ page }) => {
  await signUpManager(page)
  await page.goto('/app/staff')
  await page.getByLabel('Name', { exact: true }).fill('Bad Number')
  await page.getByLabel('Mobile number').fill('12345')
  await page.getByLabel('Role').selectOption('kitchen')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.locator('main').getByRole('alert')).toHaveText('Enter a Bangladeshi mobile number like 01712-345678')

  const { mobile } = await createStaff(page, 'Kamal Cook', 'kitchen')
  await page.getByLabel('Name', { exact: true }).fill('Kamal Twin')
  await page.getByLabel('Mobile number').fill(mobile)
  await page.getByLabel('Role').selectOption('kitchen')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.locator('main').getByRole('alert')).toHaveText('This number already has a Servdeck account')
})

test('manager resets a password; only the new temporary password works', async ({ page, browser }) => {
  await signUpManager(page)
  const { mobile, tempPassword: first } = await createStaff(page, 'Kona Kitchen', 'kitchen')

  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Reset password for Kona Kitchen' }).click()
  const second = await page.getByLabel('New temporary password for Kona Kitchen').inputValue()
  expect(second).toMatch(/^[A-Za-z0-9]{10}$/)
  expect(second).not.toBe(first)

  const context = await browser.newContext()
  const cook = await context.newPage()
  await logIn(cook, mobile, first)
  await expect(cook.locator('form').getByRole('alert')).toHaveText('Wrong email or password')
  await logIn(cook, mobile, second)
  await expect(cook.getByRole('heading', { name: 'Set your password' })).toBeVisible()
  await context.close()
})

test('an account that must change its password sees only the gate, even on deep links', async ({ page, browser }) => {
  await signUpManager(page)
  const { mobile, tempPassword } = await createStaff(page, 'Mona Manager', 'manager')

  const context = await browser.newContext()
  const mona = await context.newPage()
  await logIn(mona, mobile, tempPassword)
  await expect(mona.getByRole('heading', { name: 'Set your password' })).toBeVisible()

  await mona.goto('/app/staff')
  await expect(mona).toHaveURL(/\/app$/)
  await expect(mona.getByRole('heading', { name: 'Set your password' })).toBeVisible()
  await expect(mona.getByRole('heading', { name: 'Staff accounts' })).toHaveCount(0)
  await context.close()
})
