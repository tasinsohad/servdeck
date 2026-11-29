'use client'

import { useActionState, useState } from 'react'
import { Checkbox, Field, Select } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { keyStatusText } from '@/lib/admin/ai-key'
import type { AiProviderOption } from '@/lib/admin/ai-settings'
import type { AiSettings } from '@/lib/admin/schemas'
import { AdminActionForm, type AdminFormState } from '../admin-action-form'
import { removeAiKey, saveAiKey, saveAiSettings, testAiConnection } from './actions'

// Owner admins' "AI menu import" controls. The provider list comes from the server page as props (this file never
// imports src/lib/ai). The key field is write-only: the page only ever knows "saved" and the last 4 characters.

type Props = { ai: AiSettings; providers: AiProviderOption[] }

// The fields stay uncontrolled (defaultValue + onChange): React resets a form after its action, and a reset puts a
// controlled <select> back to its first option rather than the chosen one.
function ProviderFields({ ai, providers }: Props) {
  const [providerId, setProviderId] = useState(ai.provider)
  const [baseUrl, setBaseUrl] = useState(ai.baseUrl ?? '')
  const provider = providers.find((p) => p.id === providerId) ?? providers[0]
  const custom = provider.defaultBaseUrl === null
  const baseUrlField = (
    <Field
      label="Base URL"
      name="baseUrl"
      type="url"
      inputMode="url"
      maxLength={300}
      required={custom}
      defaultValue={baseUrl}
      onChange={(event) => setBaseUrl(event.target.value)}
      placeholder={provider.defaultBaseUrl ?? 'https://your-server.example.com/v1'}
      aria-describedby="ai-base-url-hint"
    />
  )
  const baseUrlHint = (
    <p id="ai-base-url-hint" className="mt-1 text-xs text-muted">
      {custom
        ? 'Your OpenAI-compatible server (https only).'
        : `Leave empty to use ${provider.defaultBaseUrl}.`}
    </p>
  )
  return (
    <>
      <Checkbox label="AI menu import on for Servdeck" name="enabled" defaultChecked={ai.enabled} />
      <p className="-mt-1 text-xs text-muted">
        Restaurants also need their own AI menu import switch on, and stay within their monthly limit.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Provider"
          name="provider"
          defaultValue={ai.provider}
          onChange={(event) => setProviderId(event.target.value)}
          options={providers.map((p) => ({ value: p.id, label: p.label }))}
        />
        <div>
          <Field
            label="Model"
            name="model"
            maxLength={120}
            autoComplete="off"
            spellCheck={false}
            defaultValue={ai.model ?? ''}
            placeholder={provider.modelPlaceholder}
            required={provider.defaultModel === null}
            aria-describedby="ai-model-hint"
          />
          <p id="ai-model-hint" className="mt-1 text-xs text-muted">
            {provider.defaultModel
              ? `Leave empty to use ${provider.defaultModel}.`
              : 'Required. Use a model that reads images.'}
          </p>
        </div>
      </div>
      {custom ? (
        <div>
          {baseUrlField}
          {baseUrlHint}
        </div>
      ) : (
        <details open={ai.baseUrl ? true : undefined} className="rounded-lg border border-line bg-paper px-3 py-2">
          <summary className="cursor-pointer text-sm font-medium text-ink">Advanced</summary>
          <div className="mt-3">
            {baseUrlField}
            {baseUrlHint}
          </div>
        </details>
      )}
    </>
  )
}

function KeyPanel({ ai, providers }: Props) {
  const [open, setOpen] = useState<'replace' | 'remove' | null>(null)
  // A key saved for another provider is not used, so the form to save the right one stays open.
  const showSave = !ai.keySaved || ai.keyMismatch || open === 'replace'
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-ink">API key</h3>
          <p aria-live="polite" className="mt-0.5 text-sm">
            <span
              className={`chip ${
                !ai.keySaved
                  ? 'bg-mist text-neutral-700'
                  : ai.keyMismatch
                    ? 'border border-amber-200 bg-amber-50 text-amber-800'
                    : 'bg-brand-tint text-brand-strong'
              }`}
            >
              {keyStatusText(ai, providers)}
            </span>
          </p>
        </div>
        {ai.keySaved && (
          <div className="flex flex-wrap gap-2">
            {/* With a key for another provider the Save key form is already open. */}
            {!ai.keyMismatch && (
              <button
                type="button"
                className="btn-secondary"
                aria-expanded={open === 'replace'}
                onClick={() => setOpen(open === 'replace' ? null : 'replace')}
              >
                Replace
              </button>
            )}
            <button
              type="button"
              className="btn-danger"
              aria-expanded={open === 'remove'}
              onClick={() => setOpen(open === 'remove' ? null : 'remove')}
            >
              Remove
            </button>
          </div>
        )}
      </div>
      {showSave && (
        <AdminActionForm
          label="Save key"
          tone="primary"
          action={saveAiKey}
          description="Stored encrypted. It is never shown again, only its last 4 characters."
        >
          <Field
            label="API key"
            name="apiKey"
            type="password"
            autoComplete="off"
            spellCheck={false}
            required
            minLength={10}
            maxLength={500}
          />
        </AdminActionForm>
      )}
      {ai.keySaved && open === 'remove' && (
        <AdminActionForm
          label="Remove key"
          tone="danger"
          action={removeAiKey}
          confirm="Remove the saved API key? AI menu import stops working until a new key is saved."
        />
      )}
    </div>
  )
}

function TestConnection() {
  const [state, formAction, pending] = useActionState<AdminFormState, FormData>(testAiConnection, {})
  return (
    <form action={formAction} aria-label="Test connection" className="space-y-2">
      <div>
        <h3 className="text-sm font-semibold text-ink">Check the connection</h3>
        <p className="mt-0.5 text-sm text-muted">Sends one tiny text request with the saved provider, model and key.</p>
      </div>
      <FormMessage state={state} />
      <button disabled={pending} className="btn-secondary">
        Test connection
      </button>
    </form>
  )
}

export function AiSettingsControls({ ai, providers }: Props) {
  return (
    <div className="space-y-6">
      <AdminActionForm
        label="Save AI settings"
        tone="primary"
        action={saveAiSettings}
        confirmChange={[
          {
            name: 'enabled',
            to: true,
            message:
              'Turn on AI menu import? Managers of restaurants with their own AI switch on can send menu photos to the chosen provider.',
          },
          {
            name: 'enabled',
            to: false,
            message: 'Turn off AI menu import? No restaurant can import a menu from photos until it is turned on again.',
          },
        ]}
      >
        {/* Remount with the saved values after a save, so the provider-dependent hints follow what was saved. */}
        <ProviderFields
          key={JSON.stringify([ai.enabled, ai.provider, ai.model, ai.baseUrl, ai.updatedAt])}
          ai={ai}
          providers={providers}
        />
      </AdminActionForm>
      <div className="border-t border-line pt-5">
        <KeyPanel
          key={`${ai.keySaved}-${ai.keyLast4 ?? ''}-${ai.keyProvider ?? ''}-${ai.keyMismatch}`}
          ai={ai}
          providers={providers}
        />
      </div>
      <div className="border-t border-line pt-5">
        <TestConnection />
      </div>
    </div>
  )
}
