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
// (the key steps are skipped then). The dev server runs with SERVDECK_FAKE_AI=1, so the model list is a canned one
// and "Test connection" answers in test mode: nothing here reaches a real provider.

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

test('pasting a key lists the provider’s models, and Test connection uses the form unsaved', async () => {
  // Nothing is saved here, so it runs even when a real key is saved on this database.
  await admin.goto('/admin/settings')
  const settings = aiSection().getByRole('form', { name: 'AI settings' })
  const provider = original.provider === 'openai' ? 'xAI Grok' : 'OpenAI'
  await settings.getByLabel('Provider').selectOption({ label: provider })
  await expect(settings.getByText('Enter the API key for this provider.')).toBeVisible()
  const modelPicker = settings.getByLabel('Model', { exact: true })
  await expect(modelPicker).toBeDisabled()

  if (original.keySaved) await expect(settings.getByText(/^The saved key is for .* — save a key for /)).toBeVisible()
  const dummy = 'e2e-dummy-not-a-real-key-list'
  await settings.getByLabel('API key').fill(dummy)
  await expect(settings.getByText('New key: saved when you click Save')).toBeVisible()
  await expect(settings.getByText(`2 models from ${provider}. Pick one that reads images.`)).toBeVisible()
  await expect(modelPicker).toHaveValue('example-vision-model')
  await modelPicker.selectOption('example-vision-model-mini')
  await settings.getByRole('button', { name: 'Reload the model list' }).click()
  await expect(modelPicker).toHaveValue('example-vision-model-mini')

  // A model the list does not have can be typed instead.
  await settings.getByRole('button', { name: 'Type a model name' }).click()
  await settings.getByLabel('Model', { exact: true }).fill('another-vision-model')
  await settings.getByRole('button', { name: 'Pick from the list' }).click()
  await expect(modelPicker).toHaveValue('another-vision-model')

  // Test mode here (SERVDECK_FAKE_AI): no request leaves the server. The form keeps what was typed.
  await settings.getByRole('button', { name: 'Test connection' }).click()
  await expect(settings.getByRole('status')).toContainText('no request was sent to the provider')
  await expect(settings.getByLabel('API key')).toHaveValue(dummy)
  await expect(settings.getByLabel('Provider')).toHaveValue(provider === 'OpenAI' ? 'openai' : 'xai')
  expect(await readAiSettings()).toMatchObject({ provider: original.provider, keySaved: original.keySaved })
})

test('an owner sets up the provider, key and model in one form, then removes the key', async () => {
  test.skip(original.keySaved, 'An API key is already saved on this database; the spec never replaces it.')
  await admin.goto('/admin/settings')
  const section = aiSection()
  const settings = section.getByRole('form', { name: 'AI settings' })
  await expect(settings.getByText('No key saved')).toBeVisible()

  // Choosing a provider and pasting a key lists that provider's models to pick from.
  await settings.getByLabel('Provider').selectOption({ label: 'OpenRouter' })
  await expect(settings.getByText('Enter the API key for this provider.')).toBeVisible()
  const last4 = Math.random().toString(36).slice(2, 6).padEnd(4, 'x')
  const dummy = `e2e-dummy-not-a-real-key-${last4}`
  const keyField = settings.getByLabel('API key')
  await expect(keyField).toHaveAttribute('type', 'password')
  await expect(keyField).toHaveAttribute('autocomplete', 'off')
  await keyField.fill(dummy)
  await expect(settings.getByText('2 models from OpenRouter. Pick one that reads images.')).toBeVisible()
  const modelPicker = settings.getByLabel('Model', { exact: true })
  await expect(modelPicker).toHaveValue('example-vendor/example-vision-model')
  await modelPicker.selectOption('example-vision-model-mini')

  // Test connection uses what is on the form, saved or not (test mode here: no request leaves the server).
  await settings.getByRole('button', { name: 'Test connection' }).click()
  await expect(settings.getByRole('status')).toContainText('no request was sent to the provider')
  await expect(keyField).toHaveValue(dummy)

  await settings.getByLabel('Reason').fill('Set up AI menu import (e2e)')
  savedKey = true
  await settings.getByRole('button', { name: 'Save AI settings' }).click()
  await expect(settings.getByRole('status')).toHaveText('AI settings and key saved.')
  await expect(settings.getByText(`Key saved · ends in ${last4}`)).toBeVisible()
  await expect(keyField).toHaveValue('')
  await expect(settings.getByLabel('Provider')).toHaveValue('openrouter')
  await expect(modelPicker).toHaveValue('example-vision-model-mini')
  expect(await admin.content()).not.toContain(dummy)

  // After a reload the saved key lists the models again, with the saved one chosen.
  await admin.reload()
  await expect(settings.getByText('2 models from OpenRouter. Pick one that reads images.')).toBeVisible()
  await expect(modelPicker).toHaveValue('example-vision-model-mini')
  await expect(keyField).toHaveAttribute('placeholder', 'Leave empty to keep the saved key')

  // The audit log records the save without the key.
  await admin.goto('/admin/audit?action=ai_key_saved')
  const row = admin.getByRole('row').filter({ hasText: owner.email }).first()
  await expect(row).toContainText('Saved the AI API key')
  await expect(row).not.toContainText(dummy)

  // The key belongs to OpenRouter: switching provider never sends it elsewhere, and the page says so.
  await admin.goto('/admin/settings')
  async function pickProvider(label: string, model: string, reason: string) {
    await settings.getByLabel('Provider').selectOption({ label })
    await settings.getByRole('button', { name: 'Type a model name' }).click()
    await settings.getByLabel('Model', { exact: true }).fill(model)
    await settings.getByLabel('Reason').fill(reason)
    await settings.getByRole('button', { name: 'Save AI settings' }).click()
    await expect(settings.getByRole('status')).toHaveText('AI settings saved.')
  }
  await pickProvider('OpenAI', 'example-vision-model', 'Trying OpenAI (e2e)')
  await expect(settings.getByText('The saved key is for OpenRouter — save a key for OpenAI')).toBeVisible()
  await pickProvider('OpenRouter', 'example-vendor/example-vision-model', 'Back to OpenRouter (e2e)')
  await expect(settings.getByText(`Key saved · ends in ${last4}`)).toBeVisible()

  await settings.getByLabel('Reason').fill('Done testing (e2e)')
  admin.once('dialog', (dialog) => dialog.accept())
  await settings.getByRole('button', { name: 'Remove key' }).click()
  await expect(settings.getByRole('status')).toHaveText('Key removed.')
  await expect(settings.getByText('No key saved')).toBeVisible()
  await expect(settings.getByRole('button', { name: 'Remove key' })).toHaveCount(0)
})

test('an owner turns AI menu import on and off', async () => {
  await admin.goto('/admin/settings')
  const section = aiSection()
  const chip = section.getByTestId('ai-import-switch')
  await expect(chip).toHaveText('Off')

  async function save(on: boolean, reason: string) {
    const form = section.getByRole('form', { name: 'AI settings' })
    await form.getByLabel('Provider').selectOption({ label: 'Anthropic' })
    await form.getByLabel('Model', { exact: true }).selectOption({ label: 'Default (claude-opus-5-5)' })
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
