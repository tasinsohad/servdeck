'use client'

import { useEffect, useRef, useState } from 'react'
import type { CustomerCall } from '@/lib/help/schemas'
import { mergeCalls } from '@/lib/help/status'
import type { TabSnapshot } from '@/lib/orders/schemas'
import { applySnapshot, nextPollDelay, statusChanges, type StatusChange, type TabViewState } from '@/lib/orders/status'
import { fetchTab } from './order-actions'

export type TabPolling = {
  view: TabViewState
  /** The tab's help calls, plus calls this page just sent that no poll has returned yet. */
  calls: CustomerCall[]
  failed: boolean
  /** The code stopped working (table disabled, code regenerated, restaurant suspended). Polling has stopped. */
  inactive: boolean
  /** Rounds whose status changed in the latest poll, for the screen-reader announcement. */
  changes: StatusChange[]
  /** Shows a call the customer just made right away and polls for its progress. */
  addSentCall: (call: CustomerCall) => void
}

/**
 * Polls the customer's tab: every 5 s while an order or a help call is in progress, otherwise every idleMs
 * (null = not until the customer calls for help), right away when the page becomes visible again, and never
 * while it is hidden. A poll that started before a call was sent is ignored, so the call never flickers away.
 */
export function useTabPolling(qrCode: string, initial: TabSnapshot, { idleMs }: { idleMs: number | null }): TabPolling {
  const [view, setView] = useState<TabViewState>({ snapshot: initial, offsetMs: 0, settled: false })
  const [sent, setSent] = useState<CustomerCall[]>([])
  const [failed, setFailed] = useState(false)
  const [inactive, setInactive] = useState(false)
  const [changes, setChanges] = useState<StatusChange[]>([])

  const snapshotRef = useRef(initial)
  const pendingSent = useRef(0)
  const pollNow = useRef<() => void>(() => {})

  useEffect(() => {
    snapshotRef.current = initial
    const receivedAt = Date.now()
    const id = setTimeout(() => {
      setView((prev) => {
        const next = applySnapshot(prev, initial, receivedAt)
        return prev.snapshot.lock && !initial.lock ? { ...next, settled: false } : next
      })
      setSent([])
    }, 0)
    return () => clearTimeout(id)
  }, [initial])

  useEffect(() => {
    let cancelled = false
    let stopped = false
    let inFlight = false
    let queued = false
    let latestSeq = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    // Seed the server-clock offset from the page's own snapshot (after render, from a timer).
    const seed = setTimeout(() => {
      if (!cancelled) setView((prev) => ({ ...prev, offsetMs: applySnapshot(prev, snapshotRef.current, Date.now()).offsetMs }))
    }, 0)

    function schedule() {
      clearTimeout(timer)
      const current = snapshotRef.current
      if (current.lock && current.lock.reason !== 'idle') return
      const delay = nextPollDelay(current, pendingSent.current, idleMs)
      if (delay !== null) timer = setTimeout(() => void poll(), delay)
    }

    async function poll() {
      if (cancelled || stopped) return
      clearTimeout(timer)
      if (document.visibilityState === 'hidden') return // polled again when the page becomes visible
      if (inFlight) {
        queued = true
        return
      }
      inFlight = true
      const seq = ++latestSeq
      try {
        const result = await fetchTab(qrCode)
        if (cancelled || seq !== latestSeq) return
        if (result.ok) {
          const receivedAt = Date.now()
          const found = statusChanges(snapshotRef.current.tab?.orders ?? [], result.snapshot.tab?.orders ?? [])
          snapshotRef.current = result.snapshot
          pendingSent.current = 0
          setView((prev) => applySnapshot(prev, result.snapshot, receivedAt))
          setSent([])
          if (found.length > 0) setChanges(found)
          setFailed(false)
        } else if (result.reason === 'inactive') {
          stopped = true
          setInactive(true)
        } else {
          setFailed(true)
        }
      } catch {
        if (!cancelled && seq === latestSeq) setFailed(true)
      } finally {
        inFlight = false
        if (!cancelled && !stopped) {
          if (queued) {
            queued = false
            void poll()
          } else {
            schedule()
          }
        }
      }
    }

    pollNow.current = () => {
      latestSeq += 1 // a poll already on its way may predate the call: ignore its answer
      void poll()
    }

    // Avoid a duplicate request right after SSR; only poll immediately if initial came from a stale router cache.
    const initialSnap = snapshotRef.current
    const initialAgeMs = Date.now() - Date.parse(initialSnap.now)
    const shouldPoll =
      !(initialSnap.lock && initialSnap.lock.reason !== 'idle') &&
      (idleMs !== null || nextPollDelay(initialSnap, 0, null) !== null)
    if (shouldPoll) {
      if (!Number.isFinite(initialAgeMs) || initialAgeMs > 3000) void poll()
      else schedule()
    }

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      const current = snapshotRef.current
      if (current.lock && current.lock.reason !== 'idle') return
      if (idleMs !== null || current.tab !== null || nextPollDelay(current, pendingSent.current, null) !== null) {
        void poll()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      clearTimeout(seed)
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [qrCode, idleMs])

  function addSentCall(call: CustomerCall) {
    pendingSent.current += 1
    setSent((prev) => [...prev.filter((c) => c.id !== call.id), call])
    pollNow.current()
  }

  return { view, calls: mergeCalls(view.snapshot.tab?.calls ?? [], sent), failed, inactive, changes, addSentCall }
}
