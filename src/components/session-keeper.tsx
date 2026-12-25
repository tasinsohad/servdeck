'use client'

import { useEffect } from 'react'
import { keepSession } from '@/lib/session-keeper'

/** Keeps this browser signed in while the page is open. renewIn: seconds, from the server (nextRenewal). */
export function SessionKeeper({ renewIn }: { renewIn: number | null }) {
  useEffect(() => (renewIn === null ? undefined : keepSession(renewIn)), [renewIn])
  return null
}
