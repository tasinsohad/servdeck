'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { createBrowserSupabase } from '@/lib/supabase/browser'

export type LiveTable = 'orders' | 'table_sessions'

type Status = 'connecting' | 'live' | 'offline'

const LABEL: Record<Status, string> = { connecting: 'Connecting…', live: 'Live', offline: 'Reconnecting…' }
const FALLBACK_MS = 30_000

/**
 * Keeps a staff screen current: any change to these tables for this restaurant re-renders the page from
 * the server (payloads are never rendered). RLS decides which rows this user is told about.
 */
export function LiveUpdates({ restaurantId, tables }: { restaurantId: string; tables: LiveTable[] }) {
  const router = useRouter()
  const [status, setStatus] = useState<Status>('connecting')
  const watched = tables.join(',')

  useEffect(() => {
    const supabase = createBrowserSupabase()
    let cancelled = false
    let pending: ReturnType<typeof setTimeout> | undefined
    // A new order writes several rows at once: refresh once for the burst. Every trigger goes through here.
    const refresh = () => {
      if (cancelled) return
      clearTimeout(pending)
      pending = setTimeout(() => {
        if (!cancelled) router.refresh()
      }, 250)
    }

    // A topic of its own per mount, so a fast remount never reuses a channel that is still leaving.
    const topic = `staff-live:${restaurantId}:${watched}:${Math.random().toString(36).slice(2)}`
    const channel = supabase.channel(topic, {
      config: { postgres_changes_options: { wait: true } },
    })
    for (const table of watched.split(',')) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table, filter: `restaurant_id=eq.${restaurantId}` },
        refresh,
      )
    }
    channel.subscribe((state) => {
      if (cancelled) return
      if (state === 'SUBSCRIBED') {
        setStatus('live')
        refresh() // catch up on anything that changed while (re)connecting
      } else {
        setStatus(state === 'CLOSED' ? 'connecting' : 'offline')
      }
    })

    // Fallbacks for a socket that drops silently: on focus and every 30 s.
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    const interval = setInterval(onVisible, FALLBACK_MS)

    return () => {
      cancelled = true
      clearTimeout(pending)
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
      void supabase.removeChannel(channel)
    }
  }, [restaurantId, watched, router])

  return (
    <p
      role="status"
      aria-label="Live updates"
      className={`rounded-full px-3 py-1 text-sm ${status === 'live' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-900'}`}
    >
      {LABEL[status]}
    </p>
  )
}
