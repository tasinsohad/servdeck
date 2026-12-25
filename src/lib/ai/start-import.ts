import 'server-only'
import { after } from 'next/server'
import { onAmplify } from '@/lib/host'
import { siteUrl } from '@/lib/site'
import { importReadToken } from './import-read-token'
import { runMenuImport } from './run-import'
import type { MenuReader } from './types'

/** How long the site waits before it hangs up on its own reading request. */
export const HAND_OVER_MS = 3_000

/** Stores the import as `busy` ("try again", not counted) and removes its photos. */
const UNREACHABLE: MenuReader = {
  mode: 'live',
  provider: 'custom',
  model: null,
  read: async () => ({ ok: false, error: 'busy', usage: null }),
}

/**
 * Starts reading an import's photos and returns without waiting for the result. Usually that runs after the response,
 * within the import page's maxDuration. AWS Amplify can freeze such work once the response is out, but finishes a
 * request whose caller has gone (270 s, measured 2026-12-25): there the site sends itself a request and hangs up.
 */
export async function startImportReader(importId: string): Promise<void> {
  if (!onAmplify()) {
    after(() => runMenuImport(importId))
    return
  }
  try {
    const response = await fetch(new URL('/api/menu-import/read', siteUrl()), {
      method: 'POST',
      headers: { authorization: `Bearer ${importReadToken(importId)}`, 'content-type': 'application/json' },
      body: JSON.stringify({ importId }),
      redirect: 'error',
      signal: AbortSignal.timeout(HAND_OVER_MS),
    })
    if (response.ok) return
    console.error('menu import request refused', response.status)
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') return // still reading, as planned
    console.error('menu import request failed', error instanceof Error ? error.name : typeof error)
  }
  // Does nothing if the request did claim the import after all.
  await runMenuImport(importId, UNREACHABLE)
}
