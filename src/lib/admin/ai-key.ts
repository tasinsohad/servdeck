import type { AiSettings } from './schemas'

// The settings page's words for the saved API key. No imports beyond types, so the (client) settings form can use it
// without pulling src/lib/ai into the browser.

type ProviderLabel = { id: string; label: string }

/** The key chip: "Key saved · ends in 1a2b", or why a saved key is not used (saved for another provider or host). */
export function keyStatusText(ai: AiSettings, providers: readonly ProviderLabel[]): string {
  if (!ai.keySaved) return 'No key saved'
  if (ai.keyMismatch) {
    const label = (id: string | null) => providers.find((p) => p.id === id)?.label ?? 'another provider'
    return ai.keyProvider && ai.keyProvider !== ai.provider
      ? `The saved key is for ${label(ai.keyProvider)} — save a key for ${label(ai.provider)}`
      : 'The saved key is for another base URL — save a key for this one'
  }
  return ai.keyLast4 ? `Key saved · ends in ${ai.keyLast4}` : 'Key saved'
}
