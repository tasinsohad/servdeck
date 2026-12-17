import { expect, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test'

export const PASSWORD = 'correct-horse-42'

/**
 * Whether the dev server offers Bangla (NEXT_PUBLIC_BANGLA=1, src/lib/languages.ts). Off by default: every screen is
 * English only and the English labels drop "in English". Run the suite with NEXT_PUBLIC_BANGLA=1 set for both the
 * server and Playwright to test the Bangla screens too.
 */
export const BANGLA = process.env.NEXT_PUBLIC_BANGLA === '1'

/** An English field's label: "Name in English" with Bangla on offer, "Name" without. */
export function en(label: string): string {
  return BANGLA ? label : label.replace(/ in English/, '')
}

/** Fills a Bangla field, which only exists with Bangla on offer. */
async function fillBangla(field: Locator, value: string) {
  if (BANGLA) await field.fill(value)
}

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

/** Opens a header-triggered dialog when it is not already open and returns it. Triggers can appear twice (header and empty state): the header one comes first. */
async function openDialog(page: Page, trigger: string, dialogName: string) {
  const dialog = page.getByRole('dialog', { name: dialogName, exact: true })
  if (!(await dialog.isVisible())) await page.getByRole('button', { name: trigger, exact: true }).first().click()
  await expect(dialog).toBeVisible()
  return dialog
}

/** Opens the Add category dialog on /app/menu and returns its form. */
export async function openAddCategory(page: Page) {
  const dialog = await openDialog(page, 'Add new category', 'Add category')
  return dialog.getByRole('form', { name: 'Add category' })
}

/** Opens the Add dish panel on /app/menu and returns its form. */
export async function openAddDish(page: Page) {
  const dialog = await openDialog(page, 'Add menu item', 'Add dish')
  return dialog.getByRole('form', { name: 'Add dish' })
}

/**
 * Opens the "⋯" menu of a row (`More actions for <name>`) inside `scope` and clicks one of its items.
 * Pass `confirm: true` for an item that asks window.confirm (it is accepted).
 */
export async function rowAction(page: Page, scope: Page | Locator, name: string, item: string, confirm = false) {
  const menu = await openRowMenu(scope, name)
  if (confirm) page.once('dialog', (dialog) => dialog.accept())
  await menu.getByRole('button', { name: item, exact: true }).click()
}

/** Opens the "⋯" menu of a row and returns its list (the items are hidden again once it closes). */
export async function openRowMenu(scope: Page | Locator, name: string) {
  const trigger = scope.getByRole('button', { name: `More actions for ${name}`, exact: true })
  await trigger.scrollIntoViewIfNeeded()
  await trigger.click()
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  return scope.getByRole('group', { name: `More actions for ${name}`, exact: true })
}

/** Asserts that a row's menu offers `item` (opens the menu, then closes it with Escape). */
export async function expectRowItem(page: Page, scope: Page | Locator, name: string, item: string) {
  const menu = await openRowMenu(scope, name)
  await expect(menu.getByRole('button', { name: item, exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
}

/** Opens the Edit category dialog of a category on /app/menu and returns its form. */
export async function openEditCategory(page: Page, name: string) {
  await page.getByRole('button', { name: `Edit category ${name}`, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit category', exact: true })
  await expect(dialog).toBeVisible()
  return dialog.getByRole('form', { name: 'Edit category' })
}

/** Opens the Edit table dialog of a table on /app/tables and returns its form. */
export async function openEditTable(page: Page, label: string) {
  await page.getByRole('button', { name: `Edit ${label}`, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit table', exact: true })
  await expect(dialog).toBeVisible()
  return dialog.getByRole('form', { name: 'Edit table' })
}

/** Closes the open create dialog with its Done button (shown after a successful add). */
export async function closeDialog(page: Page) {
  await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

/** Adds a menu category from /app/menu (stays on /app/menu, dialog closed). */
export async function addCategory(page: Page, nameEn: string, nameBn = '') {
  await page.goto('/app/menu')
  const form = await openAddCategory(page)
  await form.getByLabel(en('Name in English'), { exact: true }).fill(nameEn)
  await fillBangla(form.getByLabel('Name in Bangla (optional)', { exact: true }), nameBn)
  await form.getByRole('button', { name: 'Add category', exact: true }).click()
  await expect(form.getByRole('status')).toHaveText(`Added ${nameEn}`)
  await closeDialog(page)
}

/** Adds a dish to a category from /app/menu (stays on /app/menu, panel closed). Price is typed in taka, e.g. '250'. */
export async function addDish(
  page: Page,
  dish: { category: string; nameEn: string; nameBn?: string; price: string },
) {
  await page.goto('/app/menu')
  const form = await openAddDish(page)
  await form.getByLabel('Category').selectOption({ label: dish.category })
  await form.getByLabel(en('Name in English'), { exact: true }).fill(dish.nameEn)
  await fillBangla(form.getByLabel('Name in Bangla (optional)', { exact: true }), dish.nameBn ?? '')
  await form.getByLabel('Price (৳)').fill(dish.price)
  await form.getByRole('button', { name: 'Add dish', exact: true }).click()
  await expect(form.getByRole('status')).toHaveText(`Added ${dish.nameEn}`)
  await closeDialog(page)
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
  await form.getByLabel(en('Group name in English'), { exact: true }).fill(group.nameEn)
  await fillBangla(form.getByLabel('Group name in Bangla (optional)'), group.nameBn ?? '')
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
  await form.getByLabel(en('Option name in English'), { exact: true }).fill(option.nameEn)
  await fillBangla(form.getByLabel('Option name in Bangla (optional)'), option.nameBn ?? '')
  await form.getByLabel('Extra price (৳)').fill(option.price ?? '0')
  await form.getByRole('button', { name: 'Add option' }).click()
  await expect(region.getByRole('group', { name: `Option ${option.nameEn}`, exact: true })).toBeVisible()
}

/** Opens the Add tables dialog on /app/tables and returns its form. */
export async function openAddTables(page: Page) {
  const dialog = await openDialog(page, 'Add new tables', 'Add tables')
  return dialog.locator('form')
}

/** Adds `count` tables from /app/tables (dialog closed afterwards). */
export async function addTables(page: Page, count: number) {
  const form = await openAddTables(page)
  await form.getByLabel('Number of tables to add').fill(String(count))
  await form.getByRole('button', { name: 'Add tables', exact: true }).click()
  await expect(form.getByRole('status')).toHaveText(`Added ${count} table${count === 1 ? '' : 's'}`)
  await closeDialog(page)
}

/** Adds table T1 to a new restaurant and returns its customer page path (/t/<code>). */
export async function addFirstTable(page: Page): Promise<string> {
  await page.goto('/app/tables')
  await addTables(page, 1)
  const link = page.getByRole('link', { name: 'Open T1 customer page' })
  await expect(link).toBeVisible()
  const href = await link.getAttribute('href')
  expect(href).toMatch(/^\/t\/[0-9a-f]{32}$/)
  return href!
}

/** Adds `count` tables (T1…Tn) to a new restaurant and returns their customer page paths. */
export async function addTableLinks(page: Page, count: number): Promise<string[]> {
  await page.goto('/app/tables')
  await addTables(page, count)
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

/** Opens the Add staff member dialog on /app/staff and returns it. */
export async function openAddStaff(page: Page) {
  return openDialog(page, 'Add staff member', 'Add staff member')
}

/** Fills and submits the Add staff member dialog (does not wait for the result). */
export async function submitStaff(page: Page, name: string, mobile: string, role: 'waiter' | 'kitchen' | 'manager') {
  const dialog = await openAddStaff(page)
  await dialog.getByLabel('Name', { exact: true }).fill(name)
  await dialog.getByLabel('Mobile number').fill(mobile)
  await dialog.getByLabel('Role').selectOption(role)
  await dialog.getByRole('button', { name: 'Create account' }).click()
  return dialog
}

/** Creates a staff account from /app/staff and returns its mobile number and temporary password (dialog closed). */
export async function createStaff(page: Page, name: string, role: 'waiter' | 'kitchen' | 'manager') {
  const mobile = uniqueBdMobile()
  await page.goto('/app/staff')
  const dialog = await submitStaff(page, name, mobile, role)
  const tempPassword = await dialog.getByLabel('Temporary password', { exact: true }).inputValue()
  expect(tempPassword).toMatch(/^[A-Za-z0-9]{10}$/)
  await closeDialog(page)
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

/**
 * On /app/live: Take payment on a table's card and Pay & close with the prefilled payment (cash for the whole total).
 * `tap` sends the click: the default is one click. Returns the bill number the panel shows; the panel is closed again.
 */
export async function payTable(
  page: Page,
  label: string,
  tap: (button: Locator) => Promise<void> = (button) => button.click(),
): Promise<number> {
  await page.getByRole('region', { name: `Table ${label}`, exact: true }).getByRole('button', { name: 'Take payment' }).click()
  const panel = page.getByRole('dialog', { name: `Take payment · Table ${label}` })
  await expect(panel.getByRole('group', { name: 'Payment 1' }).getByLabel('Method')).toHaveValue('cash', { timeout: 15_000 })
  const pay = panel.getByRole('button', { name: 'Pay & close' })
  await expect(pay).toBeEnabled()
  await tap(pay)
  const paid = panel.getByText(/^Paid · Bill #\d+$/)
  await expect(paid).toBeVisible({ timeout: 15_000 })
  const billNo = Number(/#(\d+)$/.exec((await paid.textContent()) ?? '')?.[1])
  await panel.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(panel).toHaveCount(0)
  return billNo
}

type PrintWindow = Window & { printCalls?: number }

/**
 * Print bill prints from the page itself. Stubs the browser's print dialog, taps the button and checks that the page
 * stayed put (same URL, no new tab) and opened the dialog once, with only the receipt on paper. `finish` closes the
 * dialog (afterprint), which takes the receipt away again.
 */
export async function printFromPage(page: Page, button: Locator) {
  const url = page.url()
  const tabs = page.context().pages().length
  await page.evaluate(() => {
    const win = window as PrintWindow
    win.printCalls = 0
    win.print = () => {
      win.printCalls = (win.printCalls ?? 0) + 1
    }
  })
  await button.click()
  const root = page.locator('#receipt-print')
  await expect.poll(() => page.evaluate(() => (window as PrintWindow).printCalls), { timeout: 15_000 }).toBe(1)
  expect(page.url()).toBe(url)
  expect(page.context().pages()).toHaveLength(tabs)
  return {
    receipt: root.getByTestId('receipt'),
    /** The print styles: only the receipt on paper, and the @page size (the paper width, the receipt's height). */
    pageRule: () => root.locator('style').textContent(),
    finish: async () => {
      await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
      await expect(root).toHaveCount(0)
    },
  }
}
