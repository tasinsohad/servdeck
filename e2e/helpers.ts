import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test'

export const PASSWORD = 'correct-horse-42'

export function uniqueEmail(prefix = 'manager'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`
}

export async function signUpManager(page: Page, restaurantName = 'Test Bistro') {
  const email = uniqueEmail()
  await page.goto('/signup')
  await page.getByLabel('Restaurant name').fill(restaurantName)
  await page.getByLabel('Your name').fill('Maya Manager')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create restaurant' }).click()
  await expect(page).toHaveURL(/\/app$/)
  return { email, restaurantName }
}

/** A random valid Bangladeshi mobile number in local format, e.g. 01712345678. */
export function uniqueBdMobile(): string {
  const operator = 3 + Math.floor(Math.random() * 7) // 3–9
  const rest = String(Math.floor(Math.random() * 1e8)).padStart(8, '0')
  return `01${operator}${rest}`
}

/** Adds a menu category from /app/menu (stays on /app/menu). */
export async function addCategory(page: Page, nameEn: string, nameBn = '') {
  await page.goto('/app/menu')
  const form = page.getByRole('form', { name: 'Add category' })
  await form.getByLabel('Name in English', { exact: true }).fill(nameEn)
  await form.getByLabel('Name in Bangla (optional)', { exact: true }).fill(nameBn)
  await form.getByRole('button', { name: 'Add category', exact: true }).click()
  await expect(form.getByRole('status')).toHaveText(`Added ${nameEn}`)
}

/** Adds a dish to a category from /app/menu (stays on /app/menu). Price is typed in taka, e.g. '250'. */
export async function addDish(
  page: Page,
  dish: { category: string; nameEn: string; nameBn?: string; price: string },
) {
  await page.goto('/app/menu')
  const form = page.getByRole('form', { name: 'Add dish' })
  await form.getByLabel('Category').selectOption({ label: dish.category })
  await form.getByLabel('Name in English', { exact: true }).fill(dish.nameEn)
  await form.getByLabel('Name in Bangla (optional)', { exact: true }).fill(dish.nameBn ?? '')
  await form.getByLabel('Price (৳)').fill(dish.price)
  await form.getByRole('button', { name: 'Add dish', exact: true }).click()
  await expect(form.getByRole('status')).toHaveText(`Added ${dish.nameEn}`)
}

/** A valid 1×1 PNG, generated in memory so no binary fixture is committed. */
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
)

/** Adds an option group on the dish editor page. */
export async function addOptionGroup(
  page: Page,
  group: { nameEn: string; nameBn?: string; min: number; max: number },
) {
  const form = page.getByRole('form', { name: 'Add option group' })
  await form.getByLabel('Group name in English').fill(group.nameEn)
  await form.getByLabel('Group name in Bangla (optional)').fill(group.nameBn ?? '')
  await form.getByLabel('Minimum choices').fill(String(group.min))
  await form.getByLabel('Maximum choices').fill(String(group.max))
  await form.getByRole('button', { name: 'Add option group' }).click()
  await expect(page.getByRole('region', { name: `Option group ${group.nameEn}`, exact: true })).toBeVisible()
}

/** Adds an option to an existing group on the dish editor page. Price is the extra in taka. */
export async function addOption(
  page: Page,
  group: string,
  option: { nameEn: string; nameBn?: string; price?: string },
) {
  const region = page.getByRole('region', { name: `Option group ${group}`, exact: true })
  const form = region.getByRole('form', { name: 'Add option' })
  await form.getByLabel('Option name in English').fill(option.nameEn)
  await form.getByLabel('Option name in Bangla (optional)').fill(option.nameBn ?? '')
  await form.getByLabel('Extra price (৳)').fill(option.price ?? '0')
  await form.getByRole('button', { name: 'Add option' }).click()
  await expect(region.getByRole('group', { name: `Option ${option.nameEn}`, exact: true })).toBeVisible()
}

/** Adds table T1 to a new restaurant and returns its customer page path (/t/<code>). */
export async function addFirstTable(page: Page): Promise<string> {
  await page.goto('/app/tables')
  await page.getByLabel('Number of tables to add').fill('1')
  await page.getByRole('button', { name: 'Add tables' }).click()
  const link = page.getByRole('link', { name: 'Open T1 customer page' })
  await expect(link).toBeVisible()
  const href = await link.getAttribute('href')
  expect(href).toMatch(/^\/t\/[0-9a-f]{32}$/)
  return href!
}

/** Adds `count` tables (T1…Tn) to a new restaurant and returns their customer page paths. */
export async function addTableLinks(page: Page, count: number): Promise<string[]> {
  await page.goto('/app/tables')
  await page.getByLabel('Number of tables to add').fill(String(count))
  await page.getByRole('button', { name: 'Add tables' }).click()
  const hrefs: string[] = []
  for (let n = 1; n <= count; n++) {
    const link = page.getByRole('link', { name: `Open T${n} customer page`, exact: true })
    await expect(link).toBeVisible()
    const href = await link.getAttribute('href')
    expect(href).toMatch(/^\/t\/[0-9a-f]{32}$/)
    hrefs.push(href!)
  }
  return hrefs
}

/**
 * Signs up a manager and sets up a small menu for ordering tests:
 * Mains → Chicken Biryani ৳ 250, Fish Curry ৳ 180; Drinks → Mango Lassi ৳ 120. Returns T1…Tn paths.
 */
export async function setUpOrderingRestaurant(page: Page, name: string, tableCount: number): Promise<string[]> {
  await signUpManager(page, name)
  const tables = await addTableLinks(page, tableCount)
  await addCategory(page, 'Mains', 'প্রধান খাবার')
  await addCategory(page, 'Drinks', 'পানীয়')
  await addDish(page, { category: 'Mains', nameEn: 'Chicken Biryani', nameBn: 'চিকেন বিরিয়ানি', price: '250' })
  await addDish(page, { category: 'Mains', nameEn: 'Fish Curry', nameBn: 'মাছের ঝোল', price: '180' })
  await addDish(page, { category: 'Drinks', nameEn: 'Mango Lassi', price: '120' })
  return tables
}

/** Adds one of each dish (no options) to the cart, places the order and waits for My table. */
export async function orderDishes(page: Page, href: string, dishes: string[]) {
  await page.goto(href)
  for (const dish of dishes) {
    await page.getByRole('button', { name: `Add ${dish}`, exact: true }).click()
    const sheet = page.getByRole('dialog', { name: dish })
    await sheet.getByRole('button', { name: /^Add to cart/ }).click()
    await expect(sheet).toHaveCount(0)
  }
  await page.getByRole('button', { name: /^View cart/ }).click()
  await page.getByRole('dialog', { name: 'Your cart' }).getByRole('button', { name: 'Place order', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`${href}/table$`))
}

export const STAFF_PASSWORD = 'my-own-password-1'

/** Creates a staff account from /app/staff and returns its mobile number and temporary password. */
export async function createStaff(page: Page, name: string, role: 'waiter' | 'kitchen' | 'manager') {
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

export async function logIn(page: Page, identifier: string, password: string) {
  await page.goto('/login')
  await page.getByLabel('Email or mobile number').fill(identifier)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Log in' }).click()
}

/** Creates a kitchen or waiter account and signs it in, in its own browser context, past the first-login password change. */
export async function openStaffSession(
  browser: Browser,
  manager: Page,
  name: string,
  role: 'kitchen' | 'waiter',
): Promise<{ context: BrowserContext; page: Page }> {
  const { mobile, tempPassword } = await createStaff(manager, name, role)
  const context = await browser.newContext()
  const page = await context.newPage()
  await logIn(page, mobile, tempPassword)
  await page.getByLabel('New password', { exact: true }).fill(STAFF_PASSWORD)
  await page.getByLabel('Confirm new password').fill(STAFF_PASSWORD)
  await page.getByRole('button', { name: 'Save password' }).click()
  await expect(page.getByRole('banner').getByText(`${name} · ${role}`)).toBeVisible()
  return { context, page }
}

/** Opens a staff screen and waits until its Realtime subscription is live. */
export async function openLiveScreen(page: Page, path: '/app/kitchen' | '/app/live' | '/app') {
  await page.goto(path)
  await expect(page.getByRole('status', { name: 'Live updates' })).toHaveText('Live', { timeout: 20_000 })
}

/** On a customer page: Help → one of the three choices; waits for the dialog to close (the call went through). */
export async function callHelp(page: Page, choice: 'Call waiter' | 'Bring the bill' | 'Water') {
  await page.getByRole('button', { name: 'Help', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'How can we help?' })
  await dialog.getByRole('button', { name: choice, exact: true }).click()
  await expect(dialog).toHaveCount(0)
}
