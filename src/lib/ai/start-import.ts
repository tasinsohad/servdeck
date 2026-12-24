import 'server-only'
import { after } from 'next/server'
import { menuReaderFunction } from './menu-reader-function'
import { runMenuImport } from './run-import'
import type { MenuReader } from './types'

/** Stores the import as `busy` ("try again", not counted) and removes its photos. */
const UNREACHABLE: MenuReader = {
  mode: 'live',
  provider: 'custom',
  model: null,
  read: async () => ({ ok: false, error: 'busy', usage: null }),
}

/**
 * Starts reading an import's photos and returns without waiting for the result. With MENU_READER_FUNCTION set, the
 * AWS function functions/menu-reader does it (Amplify stops a request after 60 s; reading can take 270 s). Otherwise
 * it runs here after the response, within the import page's maxDuration.
 */
export async function startImportReader(importId: string): Promise<void> {
  const name = menuReaderFunction()
  if (!name) {
    after(() => runMenuImport(importId))
    return
  }
  try {
    const { InvokeCommand, LambdaClient } = await import('@aws-sdk/client-lambda')
    // Event: AWS queues the call and answers at once.
    await new LambdaClient({}).send(
      new InvokeCommand({
        FunctionName: name,
        InvocationType: 'Event',
        Payload: new TextEncoder().encode(JSON.stringify({ importId })),
      }),
    )
  } catch (error) {
    console.error('menu reader function could not be started', error instanceof Error ? error.name : typeof error)
    await runMenuImport(importId, UNREACHABLE)
  }
}
