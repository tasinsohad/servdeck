'use client'

import { useEffect } from 'react'
import { isNativeApp, stopNativeRing, syncWaiterShiftService } from '@/lib/mobile/native-bridge'

/** Stops native waiter background call polling once the user signs out to /login. */
export function MobileLoginCleanup() {
  useEffect(() => {
    if (!isNativeApp()) return
    void stopNativeRing()
    void syncWaiterShiftService(false)
  }, [])

  return null
}
