import { test, expect } from '@playwright/test'
import { logIn, PASSWORD, signUpManager } from './helpers'
import {
  enrolFromHeader,
  logInAdmin,
  logInWithCode,
  removePlatformAdmin,
  seedPlatformAdmin,
  submitAdminLogin,
  type SeededAdmin,
} from './admin-helpers'

// Codes are single-use per 30-second step, so a later login may wait for the next step.
test.describe.configure({ mode: 'serial', timeout: 90_000 })

let owner: SeededAdmin
let managerEmail: string

test.beforeAll(async ({ browser }) => {
  owner = await seedPlatformAdmin('owner')
  const page = await browser.newPage()
  managerEmail = (await signUpManager(page, 'Admin Auth Cafe')).email
  await page.close()
})

test.afterAll(async () => {
  await removePlatformAdmin(owner)
})

test('the admin area is closed to restaurant staff and to wrong passwords', async ({ page }) => {
  await logIn(page, managerEmail, PASSWORD)
  await expect(page).toHaveURL(/\/app$/)
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/admin\/login$/)

  const form = page.getByRole('form', { name: 'Admin login' })
  await submitAdminLogin(page, { email: managerEmail, password: PASSWORD })
  await expect(form.getByRole('alert')).toHaveText('Wrong email or password')
  await submitAdminLogin(page, { email: owner.email, password: 'not-the-password' })
  await expect(form.getByRole('alert')).toHaveText('Wrong email or password')

  await page.goto('/admin')
  await expect(page).toHaveURL(/\/admin\/login$/)
})

test('with 2FA off the password opens the overview, and an authenticator can be added from the header', async ({ page }) => {
  await logInAdmin(page, owner)
  await enrolFromHeader(page, owner)
  await expect(page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Restaurants' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Restaurants', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Sign-ups, last 30 days' }).getByRole('img')).toHaveAccessibleName(
    /sign-ups in the last 30 days/,
  )
  await expect(page.getByRole('banner')).toContainText(`${owner.email} · Owner admin`)
})

test('once an authenticator is set up, logging in asks for its code even with 2FA off', async ({ page }) => {
  await logInWithCode(page, owner)
  await page.getByRole('banner').getByRole('button', { name: 'Log out', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/login$/)
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/admin\/login$/)
})
