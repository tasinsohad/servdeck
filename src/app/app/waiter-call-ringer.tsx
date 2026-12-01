'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from 'react'
import { BellIcon, CheckIcon } from '@/components/icons'
import { useT } from '@/components/staff-text'
import { parseStaffCalls, type StaffCall } from '@/lib/help/schemas'
import { sortStaffCalls } from '@/lib/help/status'
import { isInShiftWindow, type ShiftSource } from '@/lib/staff/shift'
import {
  ensureWaiterBackgroundAccess,
  getNativeHandledCallIds,
  isNativeApp,
  keepScreenAwake,
  startNativeRing,
  stopNativeRing,
  syncNativeSilencedKeys,
  syncWaiterShiftService,
} from '@/lib/mobile/native-bridge'
import { notifyDesktop } from '@/lib/push/desktop-alerts'
import { claimHelpCall } from './help/actions'
import { usePhoneRing } from './use-chime'

const FALLBACK_POLL_MS = 15_000
const subscribeNothing = () => () => {}

/**
 * Watches incoming help calls across every staff screen for waiters, ringing like an incoming phone call
 * (native OS ringtone/vibration inside the mobile app or dual-tone Web Audio in browsers + floating "Pick up" card)
 * until the waiter picks it up or silences it.
 */
export function WaiterCallRinger({
  restaurantId,
  initialCalls,
  onShift = false,
  shiftSource = 'manual',
  effectiveShiftStart = null,
  effectiveShiftEnd = null,
}: {
  restaurantId: string
  initialCalls: StaffCall[]
  onShift?: boolean
  shiftSource?: ShiftSource
  effectiveShiftStart?: string | null
  effectiveShiftEnd?: string | null
}) {
  const t = useT()
  const router = useRouter()
  const nativeApp = useSyncExternalStore(subscribeNothing, isNativeApp, () => false)
  const [calls, setCalls] = useState<StaffCall[]>(initialCalls)
  const [prevInitial, setPrevInitial] = useState<StaffCall[]>(initialCalls)
  const [silencedKeys, setSilencedKeys] = useState<Set<string>>(() => new Set())
  const [handledIds, setHandledIds] = useState<Set<string>>(() => new Set())
  const [claimingId, setClaimingId] = useState<string | null>(null)
  const [, startTransition] = useTransition()
  const notifiedKeys = useRef<Set<string>>(new Set())

  if (prevInitial !== initialCalls) {
    setPrevInitial(initialCalls)
    setCalls(initialCalls)
  }

  const fetchLatest = useCallback(async () => {
    try {
      const { createBrowserSupabase } = await import('@/lib/supabase/browser')
      const supabase = createBrowserSupabase()
      const { data, error } = await supabase.rpc('get_active_help_calls', { p_restaurant_id: restaurantId })
      if (!error && data !== null) {
        setCalls(parseStaffCalls(data))
      }
    } catch {
      // Transient offline state; next poll or Realtime event retries.
    }
  }, [restaurantId])

  useEffect(() => {
    let cancelled = false
    let cleanup: (() => void) | undefined

    void import('@/lib/supabase/browser')
      .then(({ createBrowserSupabase }) => {
        if (cancelled) return
        const supabase = createBrowserSupabase()
        const topic = `waiter-ringer:${restaurantId}:${Math.random().toString(36).slice(2)}`
        const channel = supabase
          .channel(topic)
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'help_calls', filter: `restaurant_id=eq.${restaurantId}` },
            () => {
              void fetchLatest()
            },
          )
          .subscribe()
        cleanup = () => {
          void supabase.removeChannel(channel)
        }
      })
      .catch(() => undefined)

    const syncNativeHandled = () => {
      if (!nativeApp) return
      void getNativeHandledCallIds().then((nativeIds) => {
        if (cancelled || nativeIds.length === 0) return
        setHandledIds((prev) => {
          let changed = false
          const next = new Set(prev)
          for (const id of nativeIds) {
            if (!next.has(id)) {
              next.add(id)
              changed = true
            }
          }
          return changed ? next : prev
        })
      })
    }

    const timer = window.setInterval(() => {
      void fetchLatest()
      if (shiftSource === 'schedule' && effectiveShiftStart && effectiveShiftEnd) {
        if (isInShiftWindow(effectiveShiftStart, effectiveShiftEnd) !== onShift) {
          router.refresh()
        }
      }
    }, FALLBACK_POLL_MS)

    const onResume = () => {
      if (document.visibilityState === 'hidden') return
      syncNativeHandled()
      void fetchLatest()
      if (shiftSource === 'schedule' && effectiveShiftStart && effectiveShiftEnd) {
        if (isInShiftWindow(effectiveShiftStart, effectiveShiftEnd) !== onShift) {
          router.refresh()
        }
      }
    }
    syncNativeHandled()
    window.addEventListener('focus', onResume)
    document.addEventListener('visibilitychange', onResume)

    return () => {
      cancelled = true
      window.clearInterval(timer)
      window.removeEventListener('focus', onResume)
      document.removeEventListener('visibilitychange', onResume)
      cleanup?.()
    }
  }, [restaurantId, nativeApp, fetchLatest, shiftSource, effectiveShiftStart, effectiveShiftEnd, onShift, router])

  const openCalls = useMemo(
    () =>
      sortStaffCalls(
        calls.filter(
          (call) =>
            call.status === 'open' &&
            !handledIds.has(call.id) &&
            !handledIds.has(`${call.id}:${call.escalationCount}`),
        ),
      ),
    [calls, handledIds],
  )
  const ringingCalls = useMemo(
    () =>
      !onShift
        ? []
        : openCalls.filter((call) => !silencedKeys.has(`${call.id}:${call.escalationCount}`)),
    [onShift, openCalls, silencedKeys],
  )
  const topCall = ringingCalls[0] ?? null
  const activeCallId = topCall?.id ?? null
  const activeCallKey = topCall ? `${topCall.id}:${topCall.escalationCount}` : null
  const activeCallLabel = topCall ? t.live.callLabel(topCall.tableLabel, t.common.helpTypes[topCall.type]) : null

  const { blocked, unlockAndRing } = usePhoneRing(!nativeApp && topCall !== null)

  // Inside the native mobile app, request notification + battery permissions once, keep the
  // Android background shift poller running whenever a waiter is signed in, and sync silenced keys.
  useEffect(() => {
    if (!nativeApp) return
    void ensureWaiterBackgroundAccess()
  }, [nativeApp])

  useEffect(() => {
    if (!nativeApp) return
    void syncWaiterShiftService(true, {
      label: onShift ? t.live.onShift : undefined,
      serverUrl: typeof window !== 'undefined' ? window.location.origin : undefined,
    })
    void keepScreenAwake(onShift)
    return () => {
      if (onShift) void keepScreenAwake(false)
    }
  }, [nativeApp, onShift, t.live.onShift])

  useEffect(() => {
    if (!nativeApp) return
    void syncNativeSilencedKeys(Array.from(silencedKeys))
  }, [nativeApp, silencedKeys])

  useEffect(() => {
    if (!nativeApp) return
    if (activeCallLabel && activeCallId && activeCallKey) {
      void startNativeRing({
        title: t.live.incomingCall,
        body: activeCallLabel,
        callId: activeCallId,
        callKey: activeCallKey,
        pickUpLabel: t.live.pickUpCall,
        silenceLabel: t.live.silenceRing,
        notify: true,
      })
    } else {
      void stopNativeRing()
    }
  }, [nativeApp, activeCallId, activeCallKey, activeCallLabel, t.live.incomingCall, t.live.pickUpCall, t.live.silenceRing])

  // Fire a browser OS notification for newly arriving or newly escalated calls (native uses ServdeckRinger above).
  useEffect(() => {
    if (nativeApp) return
    for (const call of ringingCalls) {
      const key = `${call.id}:${call.escalationCount}`
      if (notifiedKeys.current.has(key)) continue
      notifiedKeys.current.add(key)
      const escalated = call.escalationCount > 0
      void notifyDesktop(
        {
          title: escalated
            ? t.live.stillWaitingTitle(call.tableLabel)
            : t.live.callLabel(call.tableLabel, t.common.helpTypes[call.type]),
          body: escalated ? t.live.stillWaitingBody(t.common.helpTypes[call.type]) : t.live.openLiveToRespond,
          tag: `help-${call.id}`,
          url: '/app/live',
        },
        { dedupe: false },
      )
    }
  }, [nativeApp, ringingCalls, t])

  if (!topCall) return null

  function pickUp(call: StaffCall) {
    const key = `${call.id}:${call.escalationCount}`
    setClaimingId(call.id)
    setHandledIds((prev) => {
      const next = new Set(prev)
      next.add(call.id)
      next.add(key)
      return next
    })
    setSilencedKeys((prev) => {
      if (prev.has(key)) return prev
      const next = new Set(prev)
      next.add(key)
      return next
    })
    setCalls((prev) => prev.map((item) => (item.id === call.id ? { ...item, status: 'claimed' } : item)))
    startTransition(async () => {
      await claimHelpCall(call.id, {}, new FormData())
      setClaimingId(null)
      await fetchLatest()
      router.refresh()
    })
  }

  function silenceAll() {
    setSilencedKeys((prev) => {
      const next = new Set(prev)
      for (const call of ringingCalls) next.add(`${call.id}:${call.escalationCount}`)
      return next
    })
  }

  return (
    <aside
      role="region"
      aria-label={t.live.incomingCall}
      aria-live="assertive"
      className="fixed right-4 bottom-20 z-40 w-[min(22rem,calc(100vw-2rem))] rounded-xl border-2 border-emerald-600 bg-white p-4 shadow-xl ring-4 ring-emerald-500/20 print:hidden lg:bottom-6"
    >
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 animate-bounce place-items-center rounded-full bg-emerald-600 text-white">
          <BellIcon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
            {t.live.incomingCall}
          </p>
          <p className="mt-0.5 text-base font-bold text-ink">
            {t.live.callLabel(topCall.tableLabel, t.common.helpTypes[topCall.type])}
          </p>
          {ringingCalls.length > 1 && (
            <p className="mt-0.5 text-xs text-neutral-600">
              {t.live.moreWaitingCalls(ringingCalls.length - 1)}
            </p>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => pickUp(topCall)}
          disabled={claimingId === topCall.id}
          className="btn-action flex-1 justify-center"
        >
          <CheckIcon className="h-4 w-4" />
          {t.live.pickUpCall}
        </button>
        {blocked && (
          <button type="button" onClick={unlockAndRing} className="btn-secondary">
            {t.live.tapToRing}
          </button>
        )}
        <button type="button" onClick={silenceAll} className="btn-secondary">
          {t.live.silenceRing}
        </button>
      </div>
    </aside>
  )
}
