'use client'

import { useEffect, useRef } from 'react'
import { joinTable } from './order-actions'

/** Rendered only while the browser has no guest id: asks for one after the page is shown, once. */
export function GuestDevice({ qrCode }: { qrCode: string }) {
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current) return
    asked.current = true
    // Offline or refused: the first order or help call makes the id instead.
    joinTable(qrCode).catch(() => {})
  }, [qrCode])
  return null
}
