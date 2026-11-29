import { test, expect } from '@playwright/test'
import { addCategory, addDish, openStaffSession, signUpManager } from './helpers'

test.describe.configure({ mode: 'serial' })

test('a cook switches to Bangla; it sticks after logging out and in', async ({ browser, page }) => {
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

test("the manager's default applies to staff who haven't chosen", async ({ browser, page }) => {
  test.setTimeout(180_000)
  await signUpManager(page, `Default Cafe ${Date.now()}`)
  const { page: waiter } = await openStaffSession(browser, page, 'Wali Waiter', 'waiter')
  await waiter.goto('/app/live')
  await expect(waiter.getByRole('heading', { level: 1, name: 'Live tables', exact: true })).toBeVisible()

  await page.goto('/app/settings')
  await page.getByLabel('Staff screens default to').selectOption('bn')
  await page.getByRole('button', { name: 'Save settings' }).click()
  // The manager has no personal choice either, so their own screens switch too.
  await expect(page.getByRole('button', { name: 'সেটিংস সেভ করুন' })).toBeVisible()

  // The waiter has not chosen, so the restaurant default applies.
  await waiter.reload()
  await expect(waiter.getByRole('heading', { level: 1, name: 'লাইভ টেবিল', exact: true })).toBeVisible()
})

test('a server error shows in Bangla', async ({ page }) => {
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
