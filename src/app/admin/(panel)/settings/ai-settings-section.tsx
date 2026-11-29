'use client'

import { startTransition, useActionState, useEffect, useId, useRef, useState } from 'react'
import { Field, TextArea } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { RefreshIcon } from '@/components/icons'
import { keyStatusText } from '@/lib/admin/ai-key'
import type { AiProviderOption } from '@/lib/admin/ai-settings'
import type { AiSettings } from '@/lib/admin/schemas'
import type { AdminFormState } from '../admin-action-form'
import { aiSettingsAction, loadAiModels } from './actions'

// Owner admins' "AI menu import" settings as one form: the switch, provider, API key, model (picked from the list
// the provider gives for the key), base URL, one reason, and Save / Test connection / Remove key. The provider list
// comes from the server page as props (this file never imports src/lib/ai). The key field is write-only: the page
// only ever knows "saved" and the last 4 characters, and the typed key is cleared once it is saved.
//
// The form is submitted by hand (onSubmit → the action) rather than with <form action>, so React never resets it:
// Test connection and a refused save keep everything the admin chose and typed.

type Props = { ai: AiSettings; providers: AiProviderOption[] }

type ModelOption = { id: string; label: string }
type ModelList =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; models: ModelOption[] }
  | { status: 'needs_key' | 'error'; error: string }

type Intent = 'save' | 'test' | 'remove_key'

const KEY_DEBOUNCE_MS = 700

const trimUrl = (url: string | null | undefined) => (url ?? '').trim().replace(/\/+$/, '')

export function AiSettingsControls({ ai, providers }: Props) {
  const [providerId, setProviderId] = useState(ai.provider)
  const [baseUrl, setBaseUrl] = useState(ai.baseUrl ?? '')
  const [apiKey, setApiKey] = useState('')
  const [model, setModel] = useState(ai.model ?? '')
  const [reason, setReason] = useState('')
  const [manualModel, setManualModel] = useState(false)
  const provider = providers.find((p) => p.id === providerId) ?? providers[0]
  const custom = provider.defaultBaseUrl === null
  // The saved key works only for the provider and base URL it was saved with.
  const savedKeyUsable =
    ai.keySaved && !ai.keyMismatch && providerId === ai.provider && trimUrl(baseUrl) === trimUrl(ai.baseUrl)
  const [models, setModels] = useState<ModelList>(savedKeyUsable ? { status: 'loading' } : { status: 'idle' })
  const request = useRef(0)
  const keyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [intent, setIntent] = useState<Intent>('save')
  const ids = useId()

  const [state, dispatch, pending] = useActionState<AdminFormState, FormData>(async (prev, form) => {
    const result = await aiSettingsAction(prev, form)
    const done = form.get('intent')
    if (!result.error && done !== 'test') {
      setReason('')
      if (done === 'save') setApiKey('')
    }
    return result
  }, {})

  /** The provider's answer, unless a newer request was made meanwhile. */
  function showModels(id: number, forProvider: string, result: Awaited<ReturnType<typeof loadAiModels>>) {
    if (id !== request.current) return
    if (result.ok) {
      setModels({ status: 'ready', models: result.models })
      // Keep a chosen model the list still has (or Anthropic's default); otherwise pick the first one listed.
      const hasDefault = providers.find((p) => p.id === forProvider)?.defaultModel != null
      setModel((current) =>
        result.models.some((m) => m.id === current) || (current === '' && hasDefault)
          ? current
          : (result.models[0]?.id ?? current),
      )
    } else {
      setModels({ status: result.needsKey ? 'needs_key' : 'error', error: result.error })
    }
  }

  /** Asks the provider for its models; an older answer that arrives late is ignored. */
  function fetchModels(next: { provider: string; baseUrl: string; apiKey: string }) {
    const id = ++request.current
    // FormData, not an object: the dev server logs a server function's plain arguments, and this carries the key.
    const form = new FormData()
    form.set('provider', next.provider)
    form.set('baseUrl', next.baseUrl)
    form.set('apiKey', next.apiKey)
    loadAiModels(form)
      .catch(() => ({ ok: false as const, error: "Couldn't load the models. Type the model name instead.", needsKey: false }))
      .then((result) => showModels(id, next.provider, result))
  }

  function reloadModels(next: { provider?: string; baseUrl?: string; apiKey?: string } = {}) {
    clearTimeout(keyTimer.current)
    setModels({ status: 'loading' })
    fetchModels({ provider: providerId, baseUrl, apiKey, ...next })
  }

  // The saved settings' models, once, when the saved key can list them (once even when React mounts twice in dev).
  const loadedSaved = useRef(false)
  useEffect(() => {
    if (savedKeyUsable && !loadedSaved.current) {
      loadedSaved.current = true
      fetchModels({ provider: ai.provider, baseUrl: ai.baseUrl ?? '', apiKey: '' })
    }
    return () => clearTimeout(keyTimer.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on first render
  }, [])

  function chooseProvider(next: string) {
    setProviderId(next)
    setModel('')
    setManualModel(false)
    // A base URL typed for one provider is not the next one's.
    setBaseUrl(next === ai.provider ? (ai.baseUrl ?? '') : '')
    reloadModels({ provider: next, baseUrl: next === ai.provider ? (ai.baseUrl ?? '') : '' })
  }

  /** A pasted or typed key lists its models once typing stops; clearing the field goes back to the saved key. */
  function typeKey(next: string) {
    setApiKey(next)
    clearTimeout(keyTimer.current)
    const key = next.trim()
    if (key.length >= 10 || (key === '' && savedKeyUsable)) {
      keyTimer.current = setTimeout(() => reloadModels({ apiKey: next }), KEY_DEBOUNCE_MS)
    }
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
    const chosen = (submitter?.value ?? 'save') as Intent
    const form = event.currentTarget
    if (chosen === 'remove_key') {
      if (!window.confirm('Remove the saved API key? AI menu import stops working until a new key is saved.')) return
    }
    if (chosen === 'save') {
      const box = form.elements.namedItem('enabled')
      if (box instanceof HTMLInputElement && box.checked !== box.defaultChecked) {
        const message = box.checked
          ? 'Turn on AI menu import? Managers of restaurants with their own AI switch on can send menu photos to the chosen provider.'
          : 'Turn off AI menu import? No restaurant can import a menu from photos until it is turned on again.'
        if (!window.confirm(message)) return
      }
    }
    setIntent(chosen)
    const data = new FormData(form, submitter)
    startTransition(() => dispatch(data))
  }

  // The chip speaks for the provider on the form: a saved key for another provider or base URL is not used for it.
  const keyMismatch = ai.keySaved && !savedKeyUsable
  const keyChip = apiKey.trim()
    ? { text: 'New key: saved when you click Save', tone: 'bg-mist text-neutral-700' }
    : {
        text: keyStatusText({ ...ai, provider: providerId, keyMismatch }, providers),
        tone: !ai.keySaved
          ? 'bg-mist text-neutral-700'
          : keyMismatch
            ? 'border border-amber-200 bg-amber-50 text-amber-800'
            : 'bg-brand-tint text-brand-strong',
      }

  const listed = models.status === 'ready' ? models.models : []
  // The chosen model stays selectable even when the list does not have it (or has not loaded yet).
  const modelOptions: ModelOption[] = [
    ...(provider.defaultModel ? [{ id: '', label: `Default (${provider.defaultModel})` }] : []),
    ...(model && !listed.some((m) => m.id === model) ? [{ id: model, label: model }] : []),
    ...listed,
  ]
  const showManual = manualModel || (models.status === 'error' && modelOptions.length === 0)

  return (
    <form aria-label="AI settings" className="space-y-5" onSubmit={submit}>
      <div>
        <label className="flex min-h-9 items-center gap-2.5 text-sm text-ink">
          <input type="checkbox" name="enabled" defaultChecked={ai.enabled} />
          <span>AI menu import on for Servdeck</span>
        </label>
        <p className="text-xs text-muted">
          Restaurants also need their own AI menu import switch on, and stay within their monthly limit.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`${ids}-provider`} className="mb-1.5 block text-sm font-medium text-neutral-700">
            Provider
          </label>
          <select
            id={`${ids}-provider`}
            name="provider"
            className="input"
            value={providerId}
            onChange={(e) => chooseProvider(e.target.value)}
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <Field
            label="API key"
            name="apiKey"
            type="password"
            autoComplete="off"
            spellCheck={false}
            maxLength={500}
            value={apiKey}
            onChange={(e) => typeKey(e.target.value)}
            placeholder={savedKeyUsable ? 'Leave empty to keep the saved key' : 'Paste the provider’s API key'}
            aria-describedby="ai-key-status"
          />
          <p id="ai-key-status" aria-live="polite" className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
            <span className={`chip whitespace-normal ${keyChip.tone}`}>{keyChip.text}</span>
            <span>Stored encrypted. Never shown again, only its last 4 characters.</span>
          </p>
        </div>
      </div>

      <div>
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            {showManual ? (
              <Field
                label="Model"
                name="model"
                maxLength={120}
                autoComplete="off"
                spellCheck={false}
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder={provider.modelPlaceholder}
                required={provider.defaultModel === null}
              />
            ) : (
              <>
                <label htmlFor={`${ids}-model`} className="mb-1.5 block text-sm font-medium text-neutral-700">
                  Model
                </label>
                <select
                  id={`${ids}-model`}
                  name="model"
                  className="input"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  required={provider.defaultModel === null}
                  disabled={modelOptions.length === 0}
                >
                  {modelOptions.length === 0 && <option value="">Add the API key to see the models</option>}
                  {modelOptions.map((m) => (
                    <option key={m.id || 'default'} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>
          <button
            type="button"
            className="btn-secondary min-h-10"
            onClick={() => reloadModels()}
            disabled={models.status === 'loading'}
            aria-label="Reload the model list"
            title="Reload the model list"
          >
            <RefreshIcon className={`h-4 w-4 ${models.status === 'loading' ? 'animate-spin' : ''}`} aria-hidden />
          </button>
        </div>
        <div aria-live="polite" className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
          <span className={models.status === 'error' ? 'font-medium text-red-700' : 'text-muted'}>
            {models.status === 'loading' && `Loading ${provider.label} models…`}
            {models.status === 'ready' &&
              `${models.models.length} model${models.models.length === 1 ? '' : 's'} from ${provider.label}. Pick one that reads images.`}
            {(models.status === 'needs_key' || models.status === 'error') && models.error}
            {models.status === 'idle' && 'Add the API key and the models load here.'}
          </span>
          <button
            type="button"
            className="font-medium text-brand-strong underline-offset-2 hover:underline"
            onClick={() => setManualModel(!showManual)}
          >
            {showManual ? 'Pick from the list' : 'Type a model name'}
          </button>
        </div>
      </div>

      <details open={custom || ai.baseUrl ? true : undefined} className="rounded-lg border border-line bg-paper px-3 py-2">
        <summary className="cursor-pointer text-sm font-medium text-ink">
          {custom ? 'Server address' : 'Advanced'}
        </summary>
        <div className="mt-3">
          <Field
            label="Base URL"
            name="baseUrl"
            type="url"
            inputMode="url"
            maxLength={300}
            required={custom}
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            onBlur={() => {
              if (custom || baseUrl.trim()) reloadModels()
            }}
            placeholder={provider.defaultBaseUrl ?? 'https://your-server.example.com/v1'}
            aria-describedby="ai-base-url-hint"
          />
          <p id="ai-base-url-hint" className="mt-1 text-xs text-muted">
            {custom ? 'Your OpenAI-compatible server (https only).' : `Leave empty to use ${provider.defaultBaseUrl}.`}
          </p>
        </div>
      </details>

      <TextArea
        label="Reason"
        name="reason"
        rows={2}
        required
        minLength={3}
        maxLength={500}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Why? This goes into the audit log."
      />

      <FormMessage state={state} />

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
        <button name="intent" value="save" disabled={pending} className="btn">
          {pending && intent === 'save' ? 'Saving…' : 'Save AI settings'}
        </button>
        <button name="intent" value="test" formNoValidate disabled={pending} className="btn-secondary">
          {pending && intent === 'test' ? 'Testing…' : 'Test connection'}
        </button>
        {ai.keySaved && (
          <button name="intent" value="remove_key" disabled={pending} className="btn-danger sm:ml-auto">
            Remove key
          </button>
        )}
      </div>
      <p className="-mt-3 text-xs text-muted">
        Test connection sends one tiny request with what is on this form, saved or not. Removing the key needs a
        reason too.
      </p>
    </form>
  )
}
