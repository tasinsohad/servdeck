import { test, expect, type BrowserContext, type Dialog, type Page } from '@playwright/test'
import { signUpManager } from './helpers'
import {
  logInAdmin,
  openRestaurant,
  removePlatformAdmin,
  restorePlatformSettings,
  seedPlatformAdmin,
  submitAdminLogin,
  type SeededAdmin,
} from './admin-helpers'

test.describe.configure({ mode: 'serial', timeout: 120_000 })

let owner: SeededAdmin
let restaurantName: string
let manager: Page
let adminContext: BrowserContext
let admin: Page

test.beforeAll(async ({ browser }) => {
  owner = await seedPlatformAdmin('owner')
  restaurantName = `Admin Settings Cafe ${Date.now()}`
  manager = await browser.newPage()
  await signUpManager(manager, restaurantName)
  adminContext = await browser.newContext()
  admin = await adminContext.newPage()
  await logInAdmin(admin, owner)
})

test.afterAll(async () => {
  // Never leave sign-ups closed or the banner on for the other specs.
  if (owner) await restorePlatformSettings(owner)
  await adminContext?.close()
  await manager?.close()
  await removePlatformAdmin(owner)
})

async function saveSettings(change: (form: ReturnType<Page['getByRole']>) => Promise<void>, reason: string) {
  await admin.goto('/admin/settings')
  const form = admin.getByRole('form', { name: 'Save settings' })
  await change(form)
  await form.getByLabel('Reason').fill(reason)
  // Closing sign-ups asks for a browser confirmation; accept it (other saves raise no dialog).
  const accept = (dialog: Dialog) => dialog.accept()
  admin.on('dialog', accept)
  await form.getByRole('button', { name: 'Save settings' }).click()
  await expect(form.getByRole('status')).toHaveText('Settings saved.')
  admin.off('dialog', accept)
}

test('the audit log lists admin actions and failed admin logins', async ({ browser }) => {
  const stranger = await browser.newContext()
  const page = await stranger.newPage()
  await submitAdminLogin(page, { email: owner.email, password: 'not-the-password' })
  await expect(page.getByRole('form', { name: 'Admin login' }).getByRole('alert')).toHaveText('Wrong email or password')
  await stranger.close()

  await openRestaurant(admin, restaurantName)
  const note = admin.getByRole('form', { name: 'Add note' })
  await note.getByLabel('Note').fill('Owner asked about printing QR cards (e2e)')
  await note.getByRole('button', { name: 'Add note' }).click()
  await expect(note.getByRole('status')).toHaveText('Note added.')

  await admin.getByRole('link', { name: 'Audit log for this restaurant' }).click()
  await expect(admin.getByRole('heading', { name: 'Audit log', level: 1 })).toBeVisible()
  await expect(admin.getByRole('row').filter({ hasText: 'Added a note' })).toContainText(owner.email)

  await admin.goto('/admin/audit?action=login_failed')
  await expect(admin.getByRole('row').filter({ hasText: owner.email }).first()).toContainText('Failed login')
})

test('closing sign-ups hides the sign-up form until they reopen', async ({ page }) => {
  await saveSettings((form) => form.getByLabel('New restaurant sign-ups open').uncheck(), 'Spam sign-ups (e2e)')
  await page.goto('/signup')
  await expect(page.getByRole('heading', { name: 'Sign-ups are paused' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Create restaurant' })).toHaveCount(0)
  await page.goto('/login')
  await expect(page.getByRole('link', { name: 'Create an account' })).toHaveCount(0)

  await saveSettings((form) => form.getByLabel('New restaurant sign-ups open').check(), 'Spam stopped (e2e)')
  await page.goto('/signup')
  await expect(page.getByRole('button', { name: 'Create restaurant' })).toBeVisible()
})

test('the announcement banner reaches restaurant staff', async () => {
  const text = 'Servdeck maintenance tonight at 11 pm (e2e)'
  await saveSettings(async (form) => {
    await form.getByLabel('Show announcement banner to restaurant staff').check()
    await form.getByLabel('Banner text (English)').fill(text)
  }, 'Planned maintenance (e2e)')
  await manager.goto('/app')
  await expect(manager.getByRole('note', { name: 'Announcement from Servdeck' })).toHaveText(text)

  await saveSettings((form) => form.getByLabel('Show announcement banner to restaurant staff').uncheck(), 'Maintenance done (e2e)')
  await manager.reload()
  await expect(manager.getByRole('note', { name: 'Announcement from Servdeck' })).toHaveCount(0)
})
