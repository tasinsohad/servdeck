import sharp from 'sharp'
import { test, expect } from '@playwright/test'
import {
  BANGLA,
  TINY_PNG,
  en,
  addCategory,
  addDish,
  addFirstTable,
  addOption,
  addOptionGroup,
  openAddCategory,
  openAddDish,
  openEditCategory,
  rowAction,
  signUpManager,
} from './helpers'

test('manager builds a menu of categories and dishes', async ({ page }) => {
  await signUpManager(page, 'Menu Cafe')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Menu', exact: true }).click()
  await expect(page).toHaveURL(/\/app\/menu$/)
  await expect(page.getByText('No categories yet')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add menu item', exact: true })).toBeDisabled()
  await expect(page.getByText('Add a category first', { exact: true })).toBeVisible()

  await addCategory(page, 'Starters')
  await addCategory(page, 'Mains', 'প্রধান খাবার')

  const form = await openAddDish(page)
  await form.getByLabel('Category').selectOption({ label: 'Mains' })
  await form.getByLabel(en('Name in English'), { exact: true }).fill('Chicken Biryani')
  await form.getByLabel('Price (৳)').fill('abc')
  await form.getByRole('button', { name: 'Add dish', exact: true }).click()
  await expect(form.getByRole('alert')).toHaveText('Enter a price like 250 or 250.50')
  // the failed save keeps everything that was typed or picked
  await expect(form.getByLabel(en('Name in English'), { exact: true })).toHaveValue('Chicken Biryani')
  await expect(form.getByLabel('Price (৳)')).toHaveValue('abc')
  await expect(form.getByLabel('Category').locator('option:checked')).toHaveText('Mains')

  await form.getByLabel('Price (৳)').fill('250')
  await form.getByRole('button', { name: 'Add dish', exact: true }).click()
  await expect(form.getByRole('status')).toHaveText('Added Chicken Biryani')
  await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  const mains = page.getByRole('region', { name: 'Category Mains', exact: true })
  const row = mains.getByRole('row', { name: /Chicken Biryani/ })
  await expect(row).toContainText('৳ 250')
  await expect(row).toContainText('Available today')

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home', exact: true }).click()
  await expect(page.getByRole('listitem').filter({ hasText: 'Add your menu' })).toContainText('Done:')
})

test('manager renames and reorders categories and dishes', async ({ page }) => {
  await signUpManager(page)
  await addCategory(page, 'Starters')
  await addCategory(page, 'Mains')
  await addDish(page, { category: 'Mains', nameEn: 'Chicken Biryani', price: '250' })
  await addDish(page, { category: 'Mains', nameEn: 'Beef Tehari', price: '220' })

  const headings = page.getByRole('region', { name: /^Category / }).getByRole('heading', { level: 2 })
  await expect(headings).toHaveText(['Starters', 'Mains'])
  await rowAction(page, page.getByRole('region', { name: 'Category Mains', exact: true }), 'Mains', 'Move up')
  await expect(headings).toHaveText(['Mains', 'Starters'])

  const mains = page.getByRole('region', { name: 'Category Mains', exact: true })
  await expect(mains.getByRole('rowheader')).toHaveText(['Chicken Biryani', 'Beef Tehari'])
  await rowAction(page, mains, 'Beef Tehari', 'Move up: Beef Tehari')
  await expect(mains.getByRole('rowheader')).toHaveText(['Beef Tehari', 'Chicken Biryani'])

  const editForm = await openEditCategory(page, 'Starters')
  await editForm.getByLabel(en('Name in English'), { exact: true }).fill('Snacks')
  if (BANGLA) await editForm.getByLabel('Name in Bangla (optional)').fill('নাস্তা')
  await editForm.getByRole('button', { name: 'Save category' }).click()
  await expect(editForm.getByRole('status')).toHaveText('Category saved')
  await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click()
  await expect(headings).toHaveText(['Mains', 'Snacks'])
  if (BANGLA) await expect(page.getByRole('region', { name: 'Category Snacks', exact: true })).toContainText('নাস্তা')

  await page.reload()
  await expect(headings).toHaveText(['Mains', 'Snacks'])
  await expect(mains.getByRole('rowheader')).toHaveText(['Beef Tehari', 'Chicken Biryani'])
  if (BANGLA) await expect(page.getByRole('region', { name: 'Category Snacks', exact: true })).toContainText('নাস্তা')
})

test('availability toggles; only empty categories can be deleted', async ({ page }) => {
  await signUpManager(page)
  await addCategory(page, 'Mains')
  await addDish(page, { category: 'Mains', nameEn: 'Fish Curry', price: '180' })

  const mains = page.getByRole('region', { name: 'Category Mains', exact: true })
  await mains.getByRole('button', { name: 'Mark unavailable: Fish Curry', exact: true }).click()
  await expect(mains.getByRole('row', { name: /Fish Curry/ })).toContainText('Unavailable today')
  await mains.getByRole('button', { name: 'Mark available: Fish Curry', exact: true }).click()
  await expect(mains.getByRole('row', { name: /Fish Curry/ })).toContainText('Available today')

  await rowAction(page, mains, 'Mains', 'Delete category', true)
  await expect(mains.getByRole('alert')).toHaveText('Move or delete its dishes first')

  await rowAction(page, mains, 'Fish Curry', 'Delete Fish Curry', true)
  await expect(mains.getByText('No dishes in this category yet.')).toBeVisible()

  await rowAction(page, mains, 'Mains', 'Delete category', true)
  await expect(mains).toHaveCount(0)
})

test('manager edits a dish and manages its option groups', async ({ page }) => {
  test.slow()
  await signUpManager(page)
  await addCategory(page, 'Mains')
  await addCategory(page, 'Specials')
  await addDish(page, { category: 'Mains', nameEn: 'Chicken Biryani', price: '250' })
  await page.getByRole('link', { name: 'Edit Chicken Biryani', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Chicken Biryani' })).toBeVisible()

  const details = page.getByRole('form', { name: 'Dish details' })
  await details.getByLabel('Category').selectOption({ label: 'Specials' })
  if (BANGLA) await details.getByLabel('Name in Bangla (optional)').fill('চিকেন বিরিয়ানি')
  await details.getByLabel(en('Description in English (optional)')).fill('Fragrant rice with tender chicken')
  await details.getByLabel('Price (৳)').fill('260.50')
  await details.getByRole('button', { name: 'Save dish' }).click()
  await expect(details.getByRole('status')).toHaveText('Dish saved')
  await page.reload()
  await expect(details.getByLabel('Price (৳)')).toHaveValue('260.50')
  if (BANGLA) await expect(details.getByLabel('Name in Bangla (optional)')).toHaveValue('চিকেন বিরিয়ানি')
  await expect(details.getByLabel('Category').locator('option:checked')).toHaveText('Specials')

  const addGroup = page.getByRole('form', { name: 'Add option group' })
  await addGroup.getByLabel(en('Group name in English')).fill('Size')
  await addGroup.getByLabel('Minimum choices').fill('2')
  await addGroup.getByLabel('Maximum choices').fill('1')
  await addGroup.getByRole('button', { name: 'Add option group' }).click()
  await expect(addGroup.getByRole('alert')).toHaveText("Minimum choices can't be more than maximum")
  await expect(addGroup.getByLabel(en('Group name in English'))).toHaveValue('Size')
  await expect(addGroup.getByLabel('Minimum choices')).toHaveValue('2')

  await addOptionGroup(page, { nameEn: 'Size', min: 1, max: 1 })
  const size = page.getByRole('region', { name: 'Option group Size', exact: true })
  await expect(size).toContainText('Required · choose 1')
  await expect(size).toContainText("Customers can't order this dish until this group has at least 1 option.")
  await addOption(page, 'Size', { nameEn: 'Regular', price: '0' })
  await addOption(page, 'Size', { nameEn: 'Large', price: '50' })
  await expect(size).not.toContainText("Customers can't order this dish")

  const large = size.getByRole('group', { name: 'Option Large', exact: true })
  await large.getByLabel('Extra price (৳)').fill('60')
  await large.getByRole('button', { name: 'Save option' }).click()
  await expect(large.getByRole('status')).toHaveText('Option saved')
  await size.getByRole('group', { name: 'Option Regular', exact: true }).getByRole('button', { name: 'Delete option' }).click()
  await expect(size.getByRole('group', { name: 'Option Regular', exact: true })).toHaveCount(0)
  await page.reload()
  await expect(large.getByLabel('Extra price (৳)')).toHaveValue('60')

  await addOptionGroup(page, { nameEn: 'Extras', min: 0, max: 2 })
  const extras = page.getByRole('region', { name: 'Option group Extras', exact: true })
  await expect(extras).toContainText('Optional · choose up to 2')
  page.once('dialog', (dialog) => dialog.accept())
  await extras.getByRole('button', { name: 'Delete group' }).click()
  await expect(extras).toHaveCount(0)
})

test('manager uploads, replaces and removes a dish photo', async ({ page }) => {
  await signUpManager(page)
  await addCategory(page, 'Mains')
  await addDish(page, { category: 'Mains', nameEn: 'Chicken Biryani', price: '250' })
  await page.getByRole('link', { name: 'Edit Chicken Biryani', exact: true }).click()

  const photo = page.getByRole('region', { name: 'Photo', exact: true })
  await expect(photo.getByText('No photo yet.')).toBeVisible()

  await photo.getByLabel('Dish photo').setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not an image'),
  })
  await photo.getByRole('button', { name: 'Upload photo' }).click()
  await expect(photo.getByRole('alert')).toHaveText('Upload a JPEG, PNG or WebP image')

  await photo.getByLabel('Dish photo').setInputFiles({ name: 'dish.png', mimeType: 'image/png', buffer: TINY_PNG })
  await photo.getByRole('button', { name: 'Upload photo' }).click()
  await expect(photo.getByRole('status')).toHaveText('Photo saved')
  const img = photo.getByRole('img', { name: 'Photo of Chicken Biryani' })
  await expect(img).toBeVisible()
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
  const firstSrc = await img.getAttribute('src')

  // replacing gives the photo a new object path
  await photo.getByLabel('Dish photo').setInputFiles({ name: 'dish2.png', mimeType: 'image/png', buffer: TINY_PNG })
  await photo.getByRole('button', { name: 'Upload photo' }).click()
  await expect(img).not.toHaveAttribute('src', firstSrc!)

  page.once('dialog', (dialog) => dialog.accept())
  await photo.getByRole('button', { name: 'Remove photo' }).click()
  await expect(photo.getByText('No photo yet.')).toBeVisible()
  await expect(photo.getByRole('img')).toHaveCount(0)
})

test('big dish photos are made smaller in the browser; big files that are not photos are refused', async ({ page }) => {
  await signUpManager(page)
  await addCategory(page, 'Mains')
  await addDish(page, { category: 'Mains', nameEn: 'Chicken Biryani', price: '250' })
  await page.getByRole('link', { name: 'Edit Chicken Biryani', exact: true }).click()

  const photo = page.getByRole('region', { name: 'Photo', exact: true })
  const uploads: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.headers()['next-action']) uploads.push(request.url())
  })
  for (const mb of [4.5, 7]) {
    // Not a picture the browser can read, so it cannot be made smaller.
    const buffer = Buffer.alloc(Math.round(mb * 1024 * 1024), 7)
    await photo.getByLabel('Dish photo').setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer })
    await photo.getByRole('button', { name: 'Upload photo' }).click()
    await expect(photo.getByRole('alert')).toHaveText('Images must be 4 MB or smaller')
  }
  expect(uploads).toHaveLength(0)
  await expect(photo.getByText('No photo yet.')).toBeVisible()

  // A 12-megapixel phone photo over 4 MB is shown, made smaller and saved.
  const big = await sharp({ create: { width: 4032, height: 3024, channels: 3, background: '#808080', noise: { type: 'gaussian', mean: 128, sigma: 60 } } })
    .jpeg({ quality: 95 })
    .toBuffer()
  expect(big.length).toBeGreaterThan(4 * 1024 * 1024)
  await photo.getByLabel('Dish photo').setInputFiles({ name: 'phone.jpg', mimeType: 'image/jpeg', buffer: big })
  const chosen = photo.getByRole('img', { name: 'Chosen photo: phone.jpg' })
  await expect(chosen).toBeVisible()
  await expect.poll(() => chosen.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1600)
  await expect(photo.getByRole('alert')).toHaveCount(0)
  await photo.getByRole('button', { name: 'Upload photo' }).click()
  await expect(photo.getByRole('status')).toHaveText('Photo saved')
  await expect(photo.getByRole('img', { name: 'Photo of Chicken Biryani' })).toBeVisible()
  // The form is ready for another photo.
  await expect(chosen).toHaveCount(0)
})

test('Add dish builds a dish with Bangla text, sizes, extras and a photo in one go', async ({ page }) => {
  test.slow()
  await signUpManager(page, 'Full Dish Cafe')
  const menuHref = await addFirstTable(page)
  await addCategory(page, 'Mains')
  await page.goto('/app/menu')

  const form = await openAddDish(page)
  // the quick path stays short: the extra sections are closed
  await expect(form.getByLabel(en('Description in English (optional)'))).toBeHidden()
  await expect(form.getByLabel('Dish photo')).toBeHidden()
  await expect(form.getByRole('button', { name: 'Add sizes', exact: true })).toBeHidden()

  await form.getByLabel('Category').selectOption({ label: 'Mains' })
  await form.getByLabel(en('Name in English'), { exact: true }).fill('Special Biryani')
  await form.getByLabel('Price (৳)').fill('250')
  await form.getByText('Description', { exact: true }).click()
  await form.getByLabel(en('Description in English (optional)')).fill('Cooked in fragrant rice')
  await form.getByText('Photo (optional)', { exact: true }).click()
  await form.getByLabel('Dish photo').setInputFiles({ name: 'dish.png', mimeType: 'image/png', buffer: TINY_PNG })
  // The chosen photo shows before anything is sent.
  await expect(form.getByRole('img', { name: 'Chosen photo: dish.png' })).toBeVisible()
  await form.getByText('Sizes & extras', { exact: true }).click()

  await form.getByRole('button', { name: 'Add sizes', exact: true }).click()
  await expect(form.getByLabel(en('Option group 1 name in English'), { exact: true })).toHaveValue('Size')
  await expect(form.getByText('Required · choose 1 · Regular, Large', { exact: true })).toBeVisible()
  await form.getByLabel('Option 2 of group 1 extra cost (৳)', { exact: true }).fill('abc')
  await form.getByRole('button', { name: 'Add dish', exact: true }).click()
  await expect(form.getByRole('alert')).toHaveText('Option group 1, option 2: Enter an extra price like 0, 20 or 20.50')
  // the failed save keeps the builder open with everything in it
  await expect(form.getByLabel('Option 2 of group 1 extra cost (৳)', { exact: true })).toHaveValue('abc')
  await expect(form.getByLabel(en('Description in English (optional)'))).toHaveValue('Cooked in fragrant rice')

  await form.getByLabel('Option 2 of group 1 extra cost (৳)', { exact: true }).fill('80')
  await expect(form.getByText('Required · choose 1 · Regular, Large +৳ 80', { exact: true })).toBeVisible()
  await form.getByRole('button', { name: 'Add extras', exact: true }).click()
  await form.getByLabel(en('Option 1 of group 2 name in English'), { exact: true }).fill('Extra egg')
  await form.getByLabel('Option 1 of group 2 extra cost (৳)', { exact: true }).fill('25')
  await form.getByLabel('Dish photo').setInputFiles({ name: 'dish.png', mimeType: 'image/png', buffer: TINY_PNG })
  await form.getByRole('button', { name: 'Add dish', exact: true }).click()
  await expect(form.getByRole('status')).toHaveText('Added Special Biryani')
  // the whole form resets, builder included
  await expect(form.getByLabel(en('Name in English'), { exact: true })).toHaveValue('')
  await expect(form.getByLabel(en('Option group 1 name in English'))).toHaveCount(0)

  const row = page.getByRole('region', { name: 'Category Mains', exact: true }).getByRole('row', { name: /Special Biryani/ })
  await expect(row).toContainText('Size · Required · choose 1')
  await expect(row).toContainText('Regular, Large +৳ 80')
  await expect(row).toContainText('Extras · Optional · up to 3')
  await expect(row).toContainText('Extra egg +৳ 25')
  await expect(row).not.toContainText('Needs options')

  await page.goto(menuHref)
  await page.getByRole('button', { name: 'Add Special Biryani', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Special Biryani' })
  await expect(sheet.getByRole('radio', { name: 'Regular', exact: true })).toBeVisible()
  await expect(sheet.getByRole('radio', { name: 'Large', exact: true })).toBeVisible()
  await expect(sheet.getByRole('checkbox', { name: 'Extra egg', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')

  await page.goto('/app/menu')
  await page.getByRole('link', { name: 'Edit Special Biryani', exact: true }).click()
  await expect(page.getByRole('form', { name: 'Dish details' }).getByLabel(en('Description in English (optional)'))).toHaveValue(
    'Cooked in fragrant rice',
  )
  const photo = page.getByRole('region', { name: 'Photo', exact: true })
  const img = photo.getByRole('img', { name: 'Photo of Special Biryani' })
  await expect(img).toBeVisible()
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
})

test('create actions live in the header; forms open in dialogs that stay open for the next one', async ({ page }) => {
  await signUpManager(page, 'Dialog Cafe')
  await page.goto('/app/menu')
  // no form on the page until a header button is clicked
  await expect(page.getByRole('form', { name: 'Add category' })).toHaveCount(0)
  await expect(page.getByRole('form', { name: 'Add dish' })).toHaveCount(0)
  const trigger = page.getByRole('button', { name: 'Add new category', exact: true }).first()

  await trigger.click()
  const dialog = page.getByRole('dialog', { name: 'Add category', exact: true })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel(en('Name in English'), { exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()

  const form = await openAddCategory(page)
  // a stray click on the backdrop does not throw away what was typed
  await form.getByLabel(en('Name in English'), { exact: true }).fill('Starters')
  await page.mouse.click(5, 5)
  await expect(dialog).toBeVisible()
  await form.getByRole('button', { name: 'Add category', exact: true }).click()
  await expect(form.getByRole('status')).toHaveText('Added Starters')
  // still open, reset, focused for the next one, and the list behind it has updated
  await expect(dialog).toBeVisible()
  await expect(form.getByLabel(en('Name in English'), { exact: true })).toHaveValue('')
  await expect(form.getByLabel(en('Name in English'), { exact: true })).toBeFocused()
  await expect(page.getByRole('region', { name: 'Category Starters', exact: true })).toBeVisible()
  await form.getByLabel(en('Name in English'), { exact: true }).fill('Mains')
  await form.getByRole('button', { name: 'Add category', exact: true }).click()
  await expect(form.getByRole('status')).toHaveText('Added Mains')
  await dialog.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Category Mains', exact: true })).toBeVisible()

  // dishes open in a slide-over that has a Close button
  await page.getByRole('button', { name: 'Add menu item', exact: true }).click()
  const panel = page.getByRole('dialog', { name: 'Add dish', exact: true })
  await expect(panel).toBeVisible()
  await panel.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(panel).toHaveCount(0)
})

test('a dish row keeps rare actions in a ⋯ menu that is keyboard friendly', async ({ page }) => {
  await signUpManager(page)
  await addCategory(page, 'Mains')
  await addDish(page, { category: 'Mains', nameEn: 'Chicken Biryani', price: '250' })
  await addDish(page, { category: 'Mains', nameEn: 'Beef Tehari', price: '220' })

  const mains = page.getByRole('region', { name: 'Category Mains', exact: true })
  const trigger = mains.getByRole('button', { name: 'More actions for Chicken Biryani', exact: true })
  const menu = mains.getByRole('group', { name: 'More actions for Chicken Biryani', exact: true })
  await expect(trigger).toHaveAttribute('aria-haspopup', 'true')
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  // Only Edit and the availability toggle are visible on the row.
  await expect(mains.getByRole('button', { name: 'Move down: Chicken Biryani', exact: true })).toBeHidden()

  await trigger.click()
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  // Focus moves to the first enabled item (Move up is disabled on the first dish), arrows move between items.
  const moveDown = menu.getByRole('button', { name: 'Move down: Chicken Biryani', exact: true })
  await expect(moveDown).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(menu.getByRole('button', { name: 'Delete Chicken Biryani', exact: true })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(moveDown).toBeFocused()

  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(trigger).toBeFocused()

  // An outside click closes it too.
  await trigger.click()
  await expect(menu).toBeVisible()
  await page.getByRole('heading', { name: 'Menu', level: 1 }).click()
  await expect(menu).toBeHidden()

  // The menu is within the viewport.
  await trigger.click()
  const box = await menu.boundingBox()
  const viewport = page.viewportSize()!
  expect(box!.x).toBeGreaterThanOrEqual(0)
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width)
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height)

  await moveDown.click()
  await expect(mains.getByRole('rowheader')).toHaveText(['Beef Tehari', 'Chicken Biryani'])
})
