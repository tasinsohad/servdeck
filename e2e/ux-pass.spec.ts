import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { TINY_PNG, addDish, addOptionGroup, createStaff, orderDishes, setUpOrderingRestaurant } from './helpers'

// One restaurant for the whole file (sign-ups are rate limited).
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

let managerContext: BrowserContext
let manager: Page
let tables: string[]

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  tables = await setUpOrderingRestaurant(manager, 'Polish Cafe', 2)
})

test.afterAll(async () => {
  await managerContext.close()
})

test('table, staff and logo actions say what they did', async () => {
  await manager.goto('/app/tables')
  manager.once('dialog', (dialog) => dialog.accept())
  await manager.getByRole('button', { name: 'New code for T2' }).click()
  const row = manager.getByRole('row').filter({ has: manager.getByLabel('Label for T2', { exact: true }) })
  await expect(row.getByRole('status')).toHaveText(
    'New code made for T2. Print its new QR card: the old one no longer works.',
  )

  await createStaff(manager, 'Dina Kitchen', 'kitchen')
  await manager.getByRole('button', { name: 'Deactivate Dina Kitchen' }).click()
  const staffRow = manager.getByRole('row', { name: /Dina Kitchen/ })
  await expect(staffRow.getByRole('status')).toHaveText('Dina Kitchen can no longer log in.')
  await expect(staffRow.getByRole('button', { name: 'Reactivate Dina Kitchen' })).toBeVisible()

  await manager.goto('/app/settings')
  const logo = manager.getByRole('region', { name: 'Logo', exact: true })
  await logo.getByLabel('Logo image').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: TINY_PNG })
  await logo.getByRole('button', { name: 'Upload logo' }).click()
  await expect(logo.getByRole('status')).toHaveText('Logo saved')
  manager.once('dialog', (dialog) => dialog.accept())
  await logo.getByRole('button', { name: 'Remove logo' }).click()
  await expect(logo.getByRole('status').filter({ hasText: 'Logo removed' })).toBeVisible()
  await expect(logo.getByText('No logo yet.')).toBeVisible()
})

test('a dish whose required option group has no options is flagged "Needs options"', async () => {
  await addDish(manager, { category: 'Mains', nameEn: 'Combo Platter', price: '300' })
  await manager.getByRole('link', { name: 'Edit Combo Platter' }).click()
  await addOptionGroup(manager, { nameEn: 'Choice', min: 1, max: 1 })

  await manager.goto('/app/menu')
  const mains = manager.getByRole('region', { name: 'Category Mains', exact: true })
  await expect(mains.getByRole('row', { name: /Combo Platter/ })).toContainText('Needs options')
  await expect(mains.getByRole('row', { name: /Chicken Biryani/ })).not.toContainText('Needs options')
  // Accessible names start with the visible text.
  await expect(mains.getByRole('button', { name: 'Mark unavailable: Combo Platter', exact: true })).toBeVisible()
  await expect(mains.getByRole('button', { name: 'Move up: Combo Platter', exact: true })).toBeVisible()
})

test('My table shows the inactive notice when the table is disabled mid-visit', async ({ page }) => {
  await orderDishes(page, tables[0], ['Mango Lassi'])
  await manager.goto('/app/tables')
  await manager.getByRole('button', { name: 'Disable T1' }).click()
  await expect(manager.getByRole('button', { name: 'Enable T1' })).toBeVisible()
  try {
    await expect(page.getByRole('alert').filter({ hasText: 'This code is no longer active' })).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByText('Please ask a staff member for help.')).toBeVisible()
    await expect(page.getByText("Couldn't refresh. Trying again…")).toHaveCount(0)
  } finally {
    await manager.getByRole('button', { name: 'Enable T1' }).click()
    await expect(manager.getByRole('button', { name: 'Disable T1' })).toBeVisible()
  }
})

test('a drag released on the backdrop keeps the cart open; a click on the backdrop closes it', async ({ page }) => {
  // T2's code was regenerated in the first test, so read its current link from the tables page.
  await manager.goto('/app/tables')
  const href = await manager.getByRole('link', { name: 'Open T2 customer page' }).getAttribute('href')
  if (!href) throw new Error('T2 has no customer link')
  await page.goto(href)
  await page.getByRole('button', { name: 'Add Mango Lassi', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Mango Lassi' })
  await sheet.getByRole('button', { name: /^Add to cart/ }).click()
  await expect(sheet).toHaveCount(0)

  await page.getByRole('button', { name: /^View cart/ }).click()
  const cart = page.getByRole('dialog', { name: 'Your cart' })
  const heading = await cart.getByRole('heading', { name: 'Your cart' }).boundingBox()
  if (!heading) throw new Error('the cart heading has no box')
  // Press inside the panel, release on the backdrop (top-left corner).
  await page.mouse.move(heading.x + 5, heading.y + heading.height / 2)
  await page.mouse.down()
  await page.mouse.move(5, 5, { steps: 5 })
  await page.mouse.up()
  await expect(cart).toBeVisible()

  await page.mouse.click(5, 5)
  await expect(cart).toHaveCount(0)
})
