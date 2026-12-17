import { test, expect } from '@playwright/test'
import { BANGLA, addCategory, addDish, createStaff, logIn, openStaffSession, signUpManager, STAFF_PASSWORD } from './helpers'

test.describe.configure({ mode: 'serial' })

test('without Bangla on offer staff see no language choice anywhere', async ({ browser, page }) => {
  test.skip(BANGLA, 'Bangla is on offer')
  test.setTimeout(180_000)
  await page.goto('/login')
  await expect(page.getByRole('button', { name: 'বাংলা', exact: true })).toHaveCount(0)
  await signUpManager(page, `English Cafe ${Date.now()}`)
  await expect(page.getByLabel('Language')).toHaveCount(0)
  await page.goto('/app/settings')
  await expect(page.getByLabel('Staff screens default to')).toHaveCount(0)
  const { page: cook } = await openStaffSession(browser, page, 'Kona Cook', 'kitchen')
  await cook.goto('/app/kitchen')
  await expect(cook.getByRole('heading', { level: 1, name: 'Kitchen', exact: true })).toBeVisible()
  await expect(cook.getByLabel('Language')).toHaveCount(0)
})

test('a cook switches to Bangla; the login page remembers it after logging out', async ({ browser, page }) => {
  test.skip(!BANGLA, 'Bangla is not on offer (NEXT_PUBLIC_BANGLA, src/lib/languages.ts)')
  test.setTimeout(180_000)
  await signUpManager(page, `Bhasha Cafe ${Date.now()}`)
  const { page: cook } = await openStaffSession(browser, page, 'Kona Cook', 'kitchen')
  await cook.goto('/app/kitchen')
  await expect(cook.getByRole('heading', { level: 1, name: 'Kitchen', exact: true })).toBeVisible()

  await cook.getByLabel('Language').selectOption('bn')
  await expect(cook.getByRole('heading', { level: 1, name: 'কিচেন', exact: true })).toBeVisible()
  await expect(cook.locator('[lang="bn"]').first()).toBeVisible()

  await cook.getByRole('button', { name: 'লগ আউট' }).click()
  // The login page remembers the language on this phone.
  await expect(cook.getByRole('button', { name: 'বাংলা', pressed: true })).toBeVisible()
})

test('a new staff member can switch to Bangla on the set-password screen, and it sticks after logging in again', async ({ browser, page }) => {
  test.skip(!BANGLA, 'Bangla is not on offer (NEXT_PUBLIC_BANGLA, src/lib/languages.ts)')
  test.setTimeout(180_000)
  await signUpManager(page, `Gate Cafe ${Date.now()}`)
  const { mobile, tempPassword } = await createStaff(page, 'Nila Waiter', 'waiter')
  const context = await browser.newContext()
  const staff = await context.newPage()
  await logIn(staff, mobile, tempPassword)
  await expect(staff.getByRole('heading', { level: 1, name: 'Set your password', exact: true })).toBeVisible()

  await staff.getByLabel('Language').selectOption('bn')
  await expect(staff.getByRole('heading', { level: 1, name: 'আপনার পাসওয়ার্ড দিন', exact: true })).toBeVisible()

  await staff.getByLabel('নতুন পাসওয়ার্ড', { exact: true }).fill(STAFF_PASSWORD)
  await staff.getByLabel('নতুন পাসওয়ার্ড আবার লিখুন').fill(STAFF_PASSWORD)
  await staff.getByRole('button', { name: 'পাসওয়ার্ড সেভ করুন' }).click()
  await expect(staff.getByRole('banner').getByText('Nila Waiter')).toBeVisible()

  await staff.getByRole('button', { name: 'লগ আউট' }).click()
  // The login page is in Bangla now (the language was remembered on this phone).
  await expect(staff.getByRole('button', { name: 'বাংলা', pressed: true })).toBeVisible()
  await staff.getByLabel('ইমেইল বা মোবাইল নম্বর').fill(mobile)
  await staff.getByLabel('পাসওয়ার্ড', { exact: true }).fill(STAFF_PASSWORD)
  await staff.getByRole('button', { name: 'লগ ইন' }).click()
  await expect(staff.getByRole('banner').getByText('Nila Waiter')).toBeVisible()
  await expect(staff.getByLabel('ভাষা')).toHaveValue('bn')
  await context.close()
})

test("the manager's default applies to staff who haven't chosen", async ({ browser, page }) => {
  test.skip(!BANGLA, 'Bangla is not on offer (NEXT_PUBLIC_BANGLA, src/lib/languages.ts)')
  test.setTimeout(180_000)
  await signUpManager(page, `Default Cafe ${Date.now()}`)
  const { page: waiter } = await openStaffSession(browser, page, 'Wali Waiter', 'waiter')
  await waiter.goto('/app/live')
  await expect(waiter.getByRole('heading', { level: 1, name: 'Live tables', exact: true })).toBeVisible()

  await page.goto('/app/settings')
  await page.getByLabel('Staff screens default to').selectOption('bn')
  await page.getByRole('button', { name: 'Save settings' }).click()
  // The manager has no personal choice either, so their own screens switch too.
  await expect(page.getByRole('button', { name: 'সেটিংস সেভ করুন', exact: true })).toBeVisible()

  // The waiter has not chosen, so the restaurant default applies.
  await waiter.reload()
  await expect(waiter.getByRole('heading', { level: 1, name: 'লাইভ টেবিল', exact: true })).toBeVisible()
})

test('a server error shows in Bangla', async ({ page }) => {
  test.skip(!BANGLA, 'Bangla is not on offer (NEXT_PUBLIC_BANGLA, src/lib/languages.ts)')
  test.setTimeout(180_000)
  await signUpManager(page, `Error Cafe ${Date.now()}`)
  await addCategory(page, 'Mains')
  await addDish(page, { category: 'Mains', nameEn: 'Chicken Biryani', price: '250' })
  await page.getByRole('link', { name: 'Edit Chicken Biryani', exact: true }).click()
  await page.getByLabel('Language').selectOption('bn')
  const photo = page.getByRole('region', { name: 'ছবি', exact: true })
  await expect(photo.getByText('এখনও কোনো ছবি নেই।')).toBeVisible()
  await photo
    .getByLabel('খাবারের ছবি')
    .setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') })
  await photo.getByRole('button', { name: 'ছবি আপলোড করুন' }).click()
  await expect(photo.getByRole('alert')).toHaveText('JPEG, PNG বা WebP ছবি দিন')
})
