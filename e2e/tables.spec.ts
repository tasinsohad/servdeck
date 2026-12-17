import { test, expect, type Page } from '@playwright/test'
import {
  addTables as addTablesViaDialog,
  expectRowItem,
  openAddTables,
  openEditTable,
  rowAction,
  signUpManager,
} from './helpers'

async function addTables(page: Page, count: number) {
  await page.goto('/app/tables')
  await addTablesViaDialog(page, count)
}

async function customerHref(page: Page, label: string) {
  const href = await page.getByRole('link', { name: `Open ${label} customer page` }).getAttribute('href')
  expect(href).toMatch(/^\/t\/[0-9a-f]{32}$/)
  return href!
}

test('manager adds tables and a QR link opens the table page', async ({ page }) => {
  await signUpManager(page, 'Table Test Cafe')
  await addTables(page, 3)
  await expect(page.getByRole('cell', { name: 'T3', exact: true })).toBeVisible()
  // Each row shows its QR code and the address it encodes (the address the manager opened the app on).
  const href = await customerHref(page, 'T1')
  await expect(page.getByRole('img', { name: 'QR code for T1', exact: true }).locator('svg')).toBeVisible()
  await expect(page.getByText(`${new URL(page.url()).origin}${href}`, { exact: true })).toBeVisible()

  await page.goto(href)
  await expect(page.getByRole('heading', { name: 'Table Test Cafe' })).toBeVisible()
  await expect(page.getByText('Table T1')).toBeVisible()
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow')
})

test('adding more tables continues the numbering', async ({ page }) => {
  await signUpManager(page)
  await addTables(page, 2)
  await addTables(page, 1)
  await expect(page.getByRole('cell', { name: 'T3', exact: true })).toBeVisible()
})

test('manager renames a table', async ({ page }) => {
  await signUpManager(page)
  await addTables(page, 1)
  const form = await openEditTable(page, 'T1')
  await form.getByLabel('Label for T1', { exact: true }).fill('Patio 1')
  await form.getByRole('button', { name: 'Rename', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('cell', { name: 'Patio 1', exact: true })).toBeVisible()
  const again = await openEditTable(page, 'Patio 1')
  await expect(again.getByLabel('Label for Patio 1', { exact: true })).toHaveValue('Patio 1')
})

test('regenerating a code makes the old printout inactive', async ({ page }) => {
  await signUpManager(page)
  await addTables(page, 1)
  const oldHref = await customerHref(page, 'T1')

  await rowAction(page, page, 'T1', 'New code for T1', true)
  await expect(page.getByRole('link', { name: 'Open T1 customer page' })).not.toHaveAttribute('href', oldHref)

  await page.goto(oldHref)
  await expect(page.getByRole('heading', { name: 'This code is no longer active' })).toBeVisible()
})

test('a disabled table shows the inactive message until re-enabled', async ({ page }) => {
  await signUpManager(page)
  await addTables(page, 1)
  const href = await customerHref(page, 'T1')

  await rowAction(page, page, 'T1', 'Disable T1')
  await expectRowItem(page, page, 'T1', 'Enable T1')
  await page.goto(href)
  await expect(page.getByRole('heading', { name: 'This code is no longer active' })).toBeVisible()

  await page.goto('/app/tables')
  await rowAction(page, page, 'T1', 'Enable T1')
  await expectRowItem(page, page, 'T1', 'Disable T1')
  await page.goto(href)
  await expect(page.getByText('Table T1')).toBeVisible()
})

test('add tables rejects an invalid count', async ({ page }) => {
  await signUpManager(page)
  await page.goto('/app/tables')
  const form = await openAddTables(page)
  await form.getByLabel('Number of tables to add').fill('500')
  await form.getByRole('button', { name: 'Add tables', exact: true }).click()
  await expect(form.getByRole('alert')).toHaveText('Enter a number from 1 to 100')
})
