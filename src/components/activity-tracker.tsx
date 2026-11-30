'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import {
  pageNameFromPath,
  sanitizeLabel,
  sanitizePath,
  tapEventFromTarget,
  usageBatcher,
  type UsageActor,
} from '@/lib/activity/tracker'

const FLUSH_INTERVAL_MS = 10_000
const SLOW_SCREEN_MS = 5_000

function visitIdFor(actor: UsageActor): string {
  try {
    const key = `sd_visit_${actor}`
    const existing = window.sessionStorage.getItem(key)
    if (existing && existing.length <= 80) return existing
    const next =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    window.sessionStorage.setItem(key, next)
    return next
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  }
}

export function ActivityTracker({
  restaurantId,
  actor,
  guestSessionId = null,
}: {
  restaurantId: string
  actor: UsageActor
  guestSessionId?: string | null
}) {
  const pathname = usePathname()
  const visitIdRef = useRef<string | null>(null)
  const lastViewRef = useRef<string>('')

  useEffect(() => {
    if (!visitIdRef.current) {
      visitIdRef.current = visitIdFor(actor)
    }
    usageBatcher.setContext({
      restaurantId,
      actor,
      visitId: visitIdRef.current,
      guestSessionId,
    })

    const onClick = (ev: MouseEvent) => {
      const target = ev.target instanceof Element ? ev.target : null
      const tap = tapEventFromTarget(target, window.location.pathname)
      if (tap) usageBatcher.push(tap)
    }

    const onError = (ev: ErrorEvent) => {
      usageBatcher.push({
        kind: 'error',
        name: sanitizeLabel(ev.message || 'Unhandled error', 120) || 'Unhandled error',
        path: sanitizePath(window.location.pathname),
      })
    }

    const onRejection = (ev: PromiseRejectionEvent) => {
      const msg = ev.reason instanceof Error ? ev.reason.message : String(ev.reason ?? 'Unhandled rejection')
      usageBatcher.push({
        kind: 'error',
        name: sanitizeLabel(msg, 120) || 'Unhandled rejection',
        path: sanitizePath(window.location.pathname),
      })
    }

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') usageBatcher.flush(true)
    }

    const onPageHide = () => usageBatcher.flush(true)

    const timer = window.setInterval(() => usageBatcher.flush(false), FLUSH_INTERVAL_MS)
    document.addEventListener('click', onClick, true)
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)

    return () => {
      window.clearInterval(timer)
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      usageBatcher.flush(true)
    }
  }, [restaurantId, actor, guestSessionId])

  useEffect(() => {
    const clean = sanitizePath(pathname)
    const key = `${actor}:${clean}`
    if (lastViewRef.current === key) return
    lastViewRef.current = key
    const name = pageNameFromPath(clean, actor)
    usageBatcher.push({ kind: 'page_view', name, path: clean })

    // Report slow screen loads once navigation timing settles (> 5 s).
    const slowTimer = window.setTimeout(() => {
      const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined
      if (nav && nav.loadEventEnd > 0 && nav.loadEventEnd - nav.startTime > SLOW_SCREEN_MS) {
        usageBatcher.push({
          kind: 'slow',
          name,
          path: clean,
          props: { ms: Math.round(nav.loadEventEnd - nav.startTime) },
        })
      }
    }, 5500)
    return () => window.clearTimeout(slowTimer)
  }, [pathname, actor])

  return null
}
