import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import {
  clearAiKey,
  logInAdmin,
  readAiSettings,
  removePlatformAdmin,
  seedPlatformAdmin,
  setAiSettings,
  type AiSettingsSnapshot,
  type SeededAdmin,
} from './admin-helpers'

// The AI settings are one global row on the shared dev database: the spec starts with the switch off, and afterAll
// puts the switch, provider, model and base URL back as it found them. It never replaces a key someone saved for real
// (the key steps are skipped then), and it never presses "Test connection" (that would call a real provider).

test.describe.configure({ mode: 'serial', timeout: 120_000 })

let owner: SeededAdmin
let original: AiSettingsSnapshot
let savedKey = false
let adminContext: BrowserContext
let admin: Page

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000) // seeding and logging in can be slow on the shared dev database
  owner = await seedPlatformAdmin('owner')
  original = await readAiSettings()
  if (original.enabled) await setAiSettings(owner, { ...original, enabled: false })
  adminContext = await browser.newContext()
  admin = await adminContext.newPage()
  await logInAdmin(admin, owner)
})

test.afterAll(async () => {
  if (owner && original) {
    await setAiSettings(owner, original)
    if (savedKey && !original.keySaved && (await readAiSettings()).keySaved) await clearAiKey(owner)
  }
  await adminContext?.close()
  await removePlatformAdmin(owner)
})

function aiSection() {
  return admin.getByRole('region', { name: 'AI menu import' })
}

test('an owner saves a provider, a model and a dummy key, then removes the key', async () => {
  test.skip(original.keySaved, 'An API key is already saved on this database; the spec never replaces it.')
  await admin.goto('/admin/settings')
  const section = aiSection()
  await expect(section.getByText('No key saved')).toBeVisible()

  const settings = section.getByRole('form', { name: 'Save AI settings' })
  await settings.getByLabel('Provider').selectOption({ label: 'OpenRouter' })
  await settings.getByLabel('Model').fill('example-vendor/example-vision-model')
  await settings.getByLabel('Reason').fill('Set up AI menu import (e2e)')
  await settings.getByRole('button', { name: 'Save AI settings' }).click()
  await expect(settings.getByRole('status')).toHaveText('AI settings saved.')
  await expect(settings.getByLabel('Provider')).toHaveValue('openrouter')
  await expect(settings.getByLabel('Model')).toHaveValue('example-vendor/example-vision-model')

  // A dummy key, never a real one.
  const last4 = Math.random().toString(36).slice(2, 6).padEnd(4, 'x')
  const dummy = `e2e-dummy-not-a-real-key-${last4}`
  const keyForm = section.getByRole('form', { name: 'Save key' })
  await expect(keyForm.getByLabel('API key')).toHaveAttribute('type', 'password')
  await expect(keyForm.getByLabel('API key')).toHaveAttribute('autocomplete', 'off')
  await keyForm.getByLabel('API key').fill(dummy)
  await keyForm.getByLabel('Reason').fill('Provider key (e2e)')
  savedKey = true
  await keyForm.getByRole('button', { name: 'Save key' }).click()
  await expect(section.getByText(`Key saved · ends in ${last4}`)).toBeVisible()
  expect(await admin.content()).not.toContain(dummy)

  // The audit log records the save without the key.
  await admin.goto('/admin/audit?action=ai_key_saved')
  const row = admin.getByRole('row').filter({ hasText: owner.email }).first()
  await expect(row).toContainText('Saved the AI API key')
  await expect(row).not.toContainText(dummy)

  // The key belongs to OpenRouter: switching provider never sends it elsewhere, and the page says so.
  await admin.goto('/admin/settings')
  async function pickProvider(label: string, model: string, reason: string) {
    const form = aiSection().getByRole('form', { name: 'Save AI settings' })
    await form.getByLabel('Provider').selectOption({ label })
    await form.getByLabel('Model').fill(model)
    await form.getByLabel('Reason').fill(reason)
    await form.getByRole('button', { name: 'Save AI settings' }).click()
    await expect(form.getByRole('status')).toHaveText('AI settings saved.')
  }
  await pickProvider('OpenAI', 'example-vision-model', 'Trying OpenAI (e2e)')
  await expect(aiSection().getByText('The saved key is for OpenRouter — save a key for OpenAI')).toBeVisible()
  await expect(aiSection().getByRole('form', { name: 'Save key' })).toBeVisible()
  await pickProvider('OpenRouter', 'example-vendor/example-vision-model', 'Back to OpenRouter (e2e)')
  await expect(aiSection().getByText(`Key saved · ends in ${last4}`)).toBeVisible()

  await aiSection().getByRole('button', { name: 'Remove', exact: true }).click()
  const removeForm = aiSection().getByRole('form', { name: 'Remove key' })
  await removeForm.getByLabel('Reason').fill('Done testing (e2e)')
  admin.once('dialog', (dialog) => dialog.accept())
  await removeForm.getByRole('button', { name: 'Remove key' }).click()
  await expect(aiSection().getByText('No key saved')).toBeVisible()
})

test('an owner turns AI menu import on and off', async () => {
  await admin.goto('/admin/settings')
  const section = aiSection()
  const chip = section.getByTestId('ai-import-switch')
  await expect(chip).toHaveText('Off')

  async function save(on: boolean, reason: string) {
    const form = section.getByRole('form', { name: 'Save AI settings' })
    await form.getByLabel('Provider').selectOption({ label: 'Anthropic' })
    await form.getByLabel('Model').fill('')
    await form.getByLabel('AI menu import on for Servdeck').setChecked(on)
    await form.getByLabel('Reason').fill(reason)
    // Turning the switch either way asks for a browser confirmation.
    let asked = ''
    admin.once('dialog', (dialog) => {
      asked = dialog.message()
      return dialog.accept()
    })
    await form.getByRole('button', { name: 'Save AI settings' }).click()
    await expect(form.getByRole('status')).toHaveText('AI settings saved.')
    expect(asked).toContain(on ? 'Turn on AI menu import?' : 'Turn off AI menu import?')
  }

  await save(true, 'Launch AI import (e2e)')
  await expect(chip).toHaveText('On')
  await admin.goto('/admin')
  await expect(admin.getByRole('group', { name: 'AI menu imports this month' })).not.toContainText('AI menu import is off')

  await admin.goto('/admin/settings')
  await save(false, 'Pause AI import (e2e)')
  await expect(chip).toHaveText('Off')
  await admin.goto('/admin')
  await expect(admin.getByRole('group', { name: 'AI menu imports this month' })).toContainText('AI menu import is off')
})
