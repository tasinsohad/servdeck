'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { isNativeApp, keepScreenAwake, listenNotificationTaps } from '@/lib/mobile/native-bridge'

/**
 * Handles Capacitor-only lifecycle behaviour across staff screens: routes notification taps
 * cleanly and keeps the display awake on kitchen boards during service.
 */
export function NativeAppSetup({ keepAwake = false }: { keepAwake?: boolean }) {
  const router = useRouter()

  useEffect(() => {
    if (!isNativeApp()) return
    let cleanup: (() => void) | undefined
    void listenNotificationTaps((url) => router.push(url)).then((stop) => {
      cleanup = stop
    })
    return () => {
      cleanup?.()
    }
  }, [router])

  useEffect(() => {
    if (!keepAwake || !isNativeApp()) return
    void keepScreenAwake(true)
    return () => {
      void keepScreenAwake(false)
    }
  }, [keepAwake])

  return null
}
