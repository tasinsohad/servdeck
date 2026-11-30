import { readFile } from 'node:fs/promises'
import { test, expect, type Page } from '@playwright/test'
import { serviceClient } from './admin-helpers'
import { addTables, openRowMenu, signUpManager } from './helpers'

// Part 10: the QR designer, the print view and the downloads. The plan is set with the service role the way part 8's
// presets set it (Starter: the branding line stays; Standard: it may be removed).
test.describe.configure({ mode: 'serial' })

async function setBranding(restaurantName: string, plan: 'starter' | 'standard', removable: boolean) {
  const { error } = await serviceClient()
    .from('restaurants')
    .update({ plan, qr_branding_removable: removable })
    .eq('name', restaurantName)
  expect(error).toBeNull()
}

function preview(page: Page) {
  return page.getByRole('region', { name: 'Preview' })
}

test('a manager styles the cards, sees them in the preview and the print view, and downloads a PNG', async ({ page }) => {
  const restaurantName = `QR Style Cafe ${Date.now()}`
  await signUpManager(page, restaurantName)
  await setBranding(restaurantName, 'starter', false)
  await page.goto('/app/tables')
  await addTables(page, 2)

  await page.getByRole('link', { name: 'QR design' }).click()
  await expect(page).toHaveURL(/\/app\/tables\/qr$/)

  // Starter: the branding switch is off and locked.
  const remove = page.getByLabel('Remove "Powered by Servdeck"')
  await expect(remove).not.toBeChecked()
  await expect(remove).toBeDisabled()
  await expect(page.getByText('Your plan keeps this line.')).toBeVisible()

  await page.getByRole('group', { name: 'Card template' }).getByLabel('Banner').check()
  await page.getByRole('group', { name: 'Dots', exact: true }).getByLabel('Rounded').check()
  await page.getByRole('group', { name: 'Headline', exact: true }).getByLabel('My own headline').check()
  await page.getByLabel('Headline text').fill('Order from your table')
  await page.getByLabel('Your text, line 1').fill('Wi-Fi: Cafe-Guest')
  await page.getByLabel('Link', { exact: true }).uncheck()

  const card = preview(page).getByRole('group', { name: 'Card for T1' })
  await expect(card.getByText('Order from your table')).toBeVisible()
  await expect(card.getByText('Wi-Fi: Cafe-Guest')).toBeVisible()
  await expect(card.getByText('powered by Servdeck')).toBeVisible()
  await expect(card).not.toContainText('/t/')
  expect(await card.innerHTML()).toContain('a0.3,0.3') // rounded dots

  // A pale colour is refused before it can print.
  await page.getByLabel('Dots colour').fill('#cccccc')
  // (filtered: Next's route announcer is also role=alert)
  const contrast = page.getByRole('alert').filter({ hasText: 'Phones may not read this code; choose a darker colour' })
  await expect(contrast).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save design' })).toBeDisabled()
  await page.getByLabel('Dots colour').fill('#1e3a8a')
  await expect(contrast).toHaveCount(0)

  await page.getByRole('button', { name: 'Save design' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'QR design saved' })).toBeVisible()

  // The print view shows the saved design on every card.
  await page.getByRole('link', { name: 'Print cards' }).click()
  await expect(page).toHaveURL(/\/app\/tables\/print$/)
  const cards = page.getByTestId('qr-card')
  await expect(cards).toHaveCount(3) // the takeaway counter card (part 3) and T1, T2
  await expect(cards.first().getByText('Takeaway', { exact: true })).toBeVisible()
  const first = cards.filter({ has: page.getByRole('group', { name: 'Card for T1' }) })
  await expect(first.getByText('Order from your table')).toBeVisible()
  await expect(first.getByText('Wi-Fi: Cafe-Guest')).toBeVisible()
  await expect(first.getByText('powered by Servdeck')).toBeVisible()
  await expect(first).not.toContainText('/t/')
  await expect(first.getByRole('img', { name: 'QR code for T1', exact: true })).toBeVisible()

  // Layouts, printed in this page (no new tab).
  await page.getByRole('link', { name: '6 per A4 page' }).click()
  await expect(page).toHaveURL(/layout=a4-6$/)
  await expect(page.getByRole('region', { name: 'Page 1' }).getByTestId('qr-card')).toHaveCount(3)
  await page.getByRole('link', { name: 'Stickers 50 mm' }).click()
  await expect(page).toHaveURL(/layout=sticker-50$/)
  const tabs = page.context().pages().length
  await page.evaluate(() => {
    const win = window as Window & { printCalls?: number }
    win.printCalls = 0
    win.print = () => {
      win.printCalls = (win.printCalls ?? 0) + 1
    }
  })
  await page.getByRole('button', { name: 'Print / Save as PDF' }).click()
  expect(await page.evaluate(() => (window as Window & { printCalls?: number }).printCalls)).toBe(1)
  await expect(page).toHaveURL(/layout=sticker-50$/)
  expect(page.context().pages()).toHaveLength(tabs)

  // One table's card as a PNG, from its row.
  await page.goto('/app/tables')
  const menu = await openRowMenu(page, 'T1')
  const downloading = page.waitForEvent('download')
  await menu.getByRole('button', { name: 'Download PNG for T1' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('qr-T1.png')
  const bytes = await readFile((await download.path())!)
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  expect(bytes.length).toBeGreaterThan(10_000)
})

test('on Standard the branding line can be removed', async ({ page }) => {
  const restaurantName = `QR Brand Cafe ${Date.now()}`
  await signUpManager(page, restaurantName)
  await setBranding(restaurantName, 'standard', true)
  await page.goto('/app/tables/qr')
  const remove = page.getByLabel('Remove "Powered by Servdeck"')
  await expect(remove).toBeEnabled()
  await remove.check()
  await expect(preview(page)).not.toContainText('powered by Servdeck')
  await page.getByRole('button', { name: 'Save design' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'QR design saved' })).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Remove "Powered by Servdeck"')).toBeChecked()

  // Back on Starter (a plan change), the line returns without the manager doing anything.
  await setBranding(restaurantName, 'starter', false)
  await page.reload()
  await expect(page.getByLabel('Remove "Powered by Servdeck"')).toBeDisabled()
  await expect(preview(page).getByText('powered by Servdeck')).toBeVisible()
})
