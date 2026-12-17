import 'server-only'
import webpush from 'web-push'
import { fail } from '@/lib/actions'
import { createAdminClient } from '@/lib/supabase/admin'
import { pushConfig } from './config'
import type { Lang } from '@/lib/i18n'
import type { PushMessage } from './messages'
import type { PushRecipient } from './schemas'
import { banglaEnabled } from '@/lib/languages'

export type SendResult = { sent: number; pruned: number; failed: number }

/** How long a push service keeps trying to deliver: a call older than this is stale anyway. */
const TTL_SECONDS = 15 * 60

function statusCodeOf(error: unknown): number | null {
  if (typeof error !== 'object' || error === null || !('statusCode' in error)) return null
  return typeof error.statusCode === 'number' ? error.statusCode : null
}

/**
 * Sends one notification to each subscription. Subscriptions the push service reports as gone (404/410) are
 * deleted; delivered ones get last_success_at. Never throws, and never logs an endpoint (they are
 * capability URLs). Without VAPID settings it sends nothing.
 */
export async function sendPush(recipients: PushRecipient[], message: PushMessage): Promise<SendResult> {
  const config = pushConfig()
  if (!config || recipients.length === 0) return { sent: 0, pruned: 0, failed: 0 }

  const payload = JSON.stringify(message)
  const results = await Promise.allSettled(
    recipients.map((recipient) =>
      webpush.sendNotification(
        { endpoint: recipient.endpoint, keys: { p256dh: recipient.p256dh, auth: recipient.auth } },
        payload,
        {
          vapidDetails: { subject: config.subject, publicKey: config.publicKey, privateKey: config.privateKey },
          TTL: TTL_SECONDS,
          urgency: 'high',
        },
      ),
    ),
  )

  const delivered: string[] = []
  const gone: string[] = []
  let failed = 0
  results.forEach((result, index) => {
    const id = recipients[index].id
    if (result.status === 'fulfilled') {
      delivered.push(id)
      return
    }
    const code = statusCodeOf(result.reason)
    if (code === 404 || code === 410) {
      gone.push(id)
    } else {
      failed += 1
      console.error('push send failed', code ?? 'no status')
    }
  })

  const admin = createAdminClient()
  if (gone.length > 0) {
    const { error } = await admin.from('push_subscriptions').delete().in('id', gone)
    if (error) fail('prune push subscriptions', error)
  }
  if (delivered.length > 0) {
    const { error } = await admin
      .from('push_subscriptions')
      .update({ last_success_at: new Date().toISOString() })
      .in('id', delivered)
    if (error) fail('record push delivery', error)
  }
  return { sent: delivered.length, pruned: gone.length, failed }
}

/** One message per language: each recipient gets the push in their own language. */
export async function sendLocalized(
  recipients: PushRecipient[],
  build: (lang: Lang) => PushMessage,
): Promise<SendResult> {
  const byLang = new Map<Lang, PushRecipient[]>()
  for (const recipient of recipients) {
    // Without Bangla on offer (languages.ts) every push is English, whatever a staff member chose earlier.
    const lang: Lang = banglaEnabled() ? recipient.lang : 'en'
    byLang.set(lang, [...(byLang.get(lang) ?? []), recipient])
  }
  const results = await Promise.all([...byLang].map(([lang, group]) => sendPush(group, build(lang))))
  return results.reduce(
    (sum, result) => ({ sent: sum.sent + result.sent, pruned: sum.pruned + result.pruned, failed: sum.failed + result.failed }),
    { sent: 0, pruned: 0, failed: 0 },
  )
}
