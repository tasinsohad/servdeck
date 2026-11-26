import { test, expect } from '@playwright/test'
import { PASSWORD, signUpManager } from './helpers'

test('manager signs up and lands in the staff app', async ({ page }) => {
  await signUpManager(page, 'Dhaka Diner')
  await expect(page.getByRole('banner').getByText('Dhaka Diner')).toBeVisible()
  await expect(page.getByRole('banner').getByText('Maya Manager · manager')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Tables', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Getting started' })).toBeVisible()
})

test('logs out, is kept out of the staff app, and logs back in', async ({ page }) => {
  const { email } = await signUpManager(page)
  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(page).toHaveURL(/\/login$/)
  await page.goto('/app')
  await expect(page).toHaveURL(/\/login$/)
  await page.getByLabel('Email or mobile number').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page).toHaveURL(/\/app$/)
})

test('signup rejects a short password', async ({ page }) => {
  await page.goto('/signup')
  await page.getByLabel('Restaurant name').fill('Short Pw Cafe')
  await page.getByLabel('Your name').fill('Sam')
  await page.getByLabel('Email').fill('sam@example.com')
  await page.getByLabel('Password').fill('short')
  await page.getByRole('button', { name: 'Create restaurant' }).click()
  await expect(page.locator('form').getByRole('alert')).toHaveText('Password must be at least 8 characters')
})

test('login rejects a wrong password', async ({ page }) => {
  const { email } = await signUpManager(page)
  await page.getByRole('button', { name: 'Log out' }).click()
  await page.getByLabel('Email or mobile number').fill(email)
  await page.getByLabel('Password').fill('wrong-password')
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page.locator('form').getByRole('alert')).toHaveText('Wrong email or password')
})
