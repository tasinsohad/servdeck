import 'server-only'
import { aiConfig, type AiConnection } from './config'
import { createFakeExtractor } from './fake-menu'
import { createAnthropicClient, createClaudeExtractor } from './menu-extract'
import { createOpenAiCompatibleExtractor } from './providers/openai-compatible'
import { providerAdapter } from './providers/registry'
import { type FetchLike, guardedFetch } from './providers/ssrf'
import type { MenuReader } from './types'

// Picks the menu reader from the configuration (./config.ts): the canned one, Claude, or an OpenAI-compatible API.
// Every live request goes through the SSRF-guarded fetch (https, public host in production, no redirects).

/** A reader for one saved connection. `fetch` is a stand-in for tests; the app uses the guarded global fetch. */
export function createMenuReader(connection: AiConnection, fetchImpl: FetchLike = guardedFetch()): MenuReader {
  const read =
    providerAdapter(connection.provider) === 'anthropic'
      ? createClaudeExtractor(
          createAnthropicClient({ apiKey: connection.apiKey, baseUrl: connection.baseUrl, fetch: fetchImpl }),
          connection.model,
        )
      : createOpenAiCompatibleExtractor({
          baseUrl: connection.baseUrl,
          apiKey: connection.apiKey,
          model: connection.model,
          fetch: fetchImpl,
        })
  return { mode: 'live', provider: connection.provider, model: connection.model, read }
}

/** The configured reader, or null when AI import is not set up ("AI import isn't set up yet"). */
export async function menuReader(): Promise<MenuReader | null> {
  const config = await aiConfig()
  if (!config) return null
  if (config.mode === 'fake') return { mode: 'fake', provider: 'fake', model: null, read: createFakeExtractor() }
  return createMenuReader(config)
}
