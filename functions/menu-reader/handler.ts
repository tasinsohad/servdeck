import { z } from 'zod'
import { runMenuImport } from '@/lib/ai/run-import'

// The AWS Lambda function that reads menu photos when the site runs on Amplify. The site starts it with
// { importId } (src/lib/ai/start-import.ts). Running it twice is harmless: an import can be claimed only once.

const eventSchema = z.object({ importId: z.uuid() })

export async function handler(event: unknown): Promise<void> {
  const parsed = eventSchema.safeParse(event)
  if (!parsed.success) {
    console.error('menu reader called without an import id')
    return
  }
  await runMenuImport(parsed.data.importId)
}
