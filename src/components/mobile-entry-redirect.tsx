'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { isNativeApp } from '@/lib/mobile/native-bridge'

/** Launches straight into the staff workspace when opened inside the installed mobile app. */
export function MobileEntryRedirect() {
  const router = useRouter()

  useEffect(() => {
    if (isNativeApp()) {
      router.replace('/app')
    }
  }, [router])

  return null
}
