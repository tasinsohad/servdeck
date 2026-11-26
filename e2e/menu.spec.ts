import { test, expect } from '@playwright/test'
import { addCategory, addDish, signUpManager } from './helpers'

test('manager builds a menu of categories and dishes', async ({ page }) => {
  await signUpManager(page, 'Menu Cafe')
  await page.getByRole('banner').getByRole('link', { name: 'Menu', exact: true }).click()
  await expect(page).toHaveURL(/\/app\/menu$/)
  await expect(page.getByText('Add a category first, then add dishes to it.')).toBeVisible()

  await addCategory(page, 'Starters')
  await addCategory(page, 'Mains', 'প্রধান খাবার')

  const form = page.getByRole('form', { name: 'Add dish' })
  await form.getByLabel('Category').selectOption({ label: 'Mains' })
  await form.getByLabel('Name in English', { exact: true }).fill('Chicken Biryani')
  await form.getByLabel('Price (৳)').fill('abc')
  await form.getByRole('button', { name: 'Add dish', exact: true }).click()
  await expect(form.getByRole('alert')).toHaveText('Enter a price like 250 or 250.50')
  // the failed save keeps everything that was typed or picked
  await expect(form.getByLabel('Name in English', { exact: true })).toHaveValue('Chicken Biryani')
  await expect(form.getByLabel('Price (৳)')).toHaveValue('abc')
  await expect(form.getByLabel('Category').locator('option:checked')).toHaveText('Mains')

  await form.getByLabel('Price (৳)').fill('250')
  await form.getByRole('button', { name: 'Add dish', exact: true }).click()
  await expect(form.getByRole('status')).toHaveText('Added Chicken Biryani')

  const mains = page.getByRole('region', { name: 'Category Mains', exact: true })
  const row = mains.getByRole('row', { name: /Chicken Biryani/ })
  await expect(row).toContainText('৳ 250')
  await expect(row).toContainText('Available today')

  await page.getByRole('banner').getByRole('link', { name: 'Home', exact: true }).click()
  await expect(page.getByRole('listitem').filter({ hasText: 'Add your menu' })).toContainText('✅')
})

test('manager renames and reorders categories and dishes', async ({ page }) => {
  await signUpManager(page)
  await addCategory(page, 'Starters')
  await addCategory(page, 'Mains')
  await addDish(page, { category: 'Mains', nameEn: 'Chicken Biryani', price: '250' })
  await addDish(page, { category: 'Mains', nameEn: 'Beef Tehari', price: '220' })

  const headings = page.getByRole('region', { name: /^Category / }).getByRole('heading', { level: 2 })
  await expect(headings).toHaveText(['Starters', 'Mains'])
  await page
    .getByRole('region', { name: 'Category Mains', exact: true })
    .getByRole('button', { name: 'Move up', exact: true })
    .click()
  await expect(headings).toHaveText(['Mains', 'Starters'])

  const mains = page.getByRole('region', { name: 'Category Mains', exact: true })
  await expect(mains.getByRole('rowheader')).toHaveText(['Chicken Biryani', 'Beef Tehari'])
  await mains.getByRole('button', { name: 'Move Beef Tehari up', exact: true }).click()
  await expect(mains.getByRole('rowheader')).toHaveText(['Beef Tehari', 'Chicken Biryani'])

  const starters = page.getByRole('region', { name: 'Category Starters', exact: true })
  await starters.getByLabel('Name in English').fill('Snacks')
  await starters.getByLabel('Name in Bangla (optional)').fill('নাস্তা')
  await starters.getByRole('button', { name: 'Save category' }).click()
  await expect(headings).toHaveText(['Mains', 'Snacks'])

  await page.reload()
  await expect(headings).toHaveText(['Mains', 'Snacks'])
  await expect(mains.getByRole('rowheader')).toHaveText(['Beef Tehari', 'Chicken Biryani'])
  await expect(
    page.getByRole('region', { name: 'Category Snacks', exact: true }).getByLabel('Name in Bangla (optional)'),
  ).toHaveValue('নাস্তা')
})

test('availability toggles; only empty categories can be deleted', async ({ page }) => {
  await signUpManager(page)
  await addCategory(page, 'Mains')
  await addDish(page, { category: 'Mains', nameEn: 'Fish Curry', price: '180' })

  const mains = page.getByRole('region', { name: 'Category Mains', exact: true })
  await mains.getByRole('button', { name: 'Mark Fish Curry unavailable', exact: true }).click()
  await expect(mains.getByRole('row', { name: /Fish Curry/ })).toContainText('Unavailable today')
  await mains.getByRole('button', { name: 'Mark Fish Curry available', exact: true }).click()
  await expect(mains.getByRole('row', { name: /Fish Curry/ })).toContainText('Available today')

  page.once('dialog', (dialog) => dialog.accept())
  await mains.getByRole('button', { name: 'Delete category', exact: true }).click()
  await expect(mains.getByRole('alert')).toHaveText('Move or delete its dishes first')

  page.once('dialog', (dialog) => dialog.accept())
  await mains.getByRole('button', { name: 'Delete Fish Curry', exact: true }).click()
  await expect(mains.getByText('No dishes in this category yet.')).toBeVisible()

  page.once('dialog', (dialog) => dialog.accept())
  await mains.getByRole('button', { name: 'Delete category', exact: true }).click()
  await expect(mains).toHaveCount(0)
})
