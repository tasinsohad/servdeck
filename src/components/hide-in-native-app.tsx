'use client'

import { useSyncExternalStore } from 'react'
import { isNativeApp } from '@/lib/mobile/native-bridge'

const never = () => () => {}

/** Leaves its children out inside the installed phone app. */
export function HideInNativeApp({ children }: { children: React.ReactNode }) {
  const native = useSyncExternalStore(never, isNativeApp, () => false)
  return native ? null : children
}
