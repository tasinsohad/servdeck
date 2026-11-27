'use client'

import { elapsedMinutes } from '@/lib/orders/status'
import { useNow } from '@/lib/use-now'

/** "3 min ago", ticking; nothing on the server. */
export function CallAge({ since }: { since: string }) {
  const now = useNow(15_000)
  return now === null ? null : <>{elapsedMinutes(since, now)} min ago</>
}
