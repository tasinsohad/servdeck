import { parseId } from '@/lib/actions'
import { importReadToken } from '@/lib/ai/import-read-token'
import { runMenuImport } from '@/lib/ai/run-import'
import { bearerMatches } from '@/lib/push/config'

export const maxDuration = 300

/**
 * AWS Amplify only: reads one import's photos inside this request. The caller (src/lib/ai/start-import.ts) hangs up
 * after a few seconds; the work goes on. Running it twice is harmless: an import can be claimed only once.
 */
export async function POST(request: Request): Promise<Response> {
  const body: unknown = await request.json().catch(() => null)
  const importId = parseId((body as { importId?: unknown } | null)?.importId)
  const token = importId && importReadToken(importId)
  if (!token || !bearerMatches(request.headers.get('authorization'), token)) {
    return Response.json({ error: 'unauthorized' }, { status: 401 })
  }
  await runMenuImport(importId)
  return new Response(null, { status: 204 })
}
