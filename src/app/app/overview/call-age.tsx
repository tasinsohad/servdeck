'use client'

import { useT } from '@/components/staff-text'
import { elapsedMinutes } from '@/lib/orders/status'
import { useNow } from '@/lib/use-now'

/** "3 min", ticking; nothing on the server. */
export function CallAge({ since }: { since: string }) {
  const t = useT()
  const now = useNow(15_000)
  return now === null ? null : <>{t.common.minutes(elapsedMinutes(since, now))}</>
}
