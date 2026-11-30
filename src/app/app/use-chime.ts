import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { newArrivals } from '@/lib/orders/status'

type AudioContextConstructor = new () => AudioContext

const SOUND_STORAGE_KEY = 'servdeck:sound'
const listeners = new Set<() => void>()

let sharedAudio: AudioContext | null = null
let audioUnavailable = false
let unlockBound = false

function readSoundPreference(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(SOUND_STORAGE_KEY) !== '0'
  } catch {
    return true
  }
}

function writeSoundPreference(enabled: boolean) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(SOUND_STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    // Storage disabled (private mode / strict settings): in-memory notification still runs for this tab.
  }
  for (const listener of listeners) listener()
}

function subscribeSound(callback: () => void) {
  listeners.add(callback)
  const onStorage = (event: StorageEvent) => {
    if (event.key === SOUND_STORAGE_KEY) callback()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(callback)
    window.removeEventListener('storage', onStorage)
  }
}

/** Shared singleton AudioContext so unlocked audio persists across tab switches without extra gestures. */
function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined' || audioUnavailable) return null
  if (sharedAudio && sharedAudio.state !== 'closed') return sharedAudio
  try {
    const scope = window as typeof window & { webkitAudioContext?: AudioContextConstructor }
    const Context: AudioContextConstructor | undefined = scope.AudioContext ?? scope.webkitAudioContext
    if (!Context) {
      audioUnavailable = true
      return null
    }
    sharedAudio = new Context()
    return sharedAudio
  } catch {
    audioUnavailable = true
    return null
  }
}

/** Schedules a crisp two-note chime once the AudioContext is actually running. */
function scheduleChime(context: AudioContext) {
  try {
    for (const [offset, frequency] of [
      [0, 880],
      [0.16, 1174.66],
    ] as const) {
      const start = context.currentTime + offset
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = 'sine'
      oscillator.frequency.setValueAtTime(frequency, start)
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(0.35, start + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.36)
      oscillator.connect(gain).connect(context.destination)
      oscillator.start(start)
      oscillator.stop(start + 0.4)
    }
  } catch {
    // A closed or suspended context: no sound this time.
  }
}

/** Schedules a two-burst dual-tone phone ring cadence (like an incoming cell-phone ring). */
function schedulePhoneRing(context: AudioContext) {
  try {
    for (const burstOffset of [0, 0.42]) {
      for (const freq of [880, 1108.73]) {
        const start = context.currentTime + burstOffset
        const osc = context.createOscillator()
        const gain = context.createGain()
        osc.type = 'triangle'
        osc.frequency.setValueAtTime(freq, start)
        gain.gain.setValueAtTime(0.0001, start)
        gain.gain.exponentialRampToValueAtTime(0.28, start + 0.02)
        gain.gain.setValueAtTime(0.28, start + 0.24)
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.30)
        osc.connect(gain).connect(context.destination)
        osc.start(start)
        osc.stop(start + 0.32)
      }
    }
  } catch {
    // Ignore closed/suspended context errors.
  }
}

async function ensureAudioRunning(): Promise<AudioContext | null> {
  const context = getSharedAudioContext()
  if (!context) return null
  try {
    if (context.state !== 'running') {
      await context.resume()
    }
    return context.state === 'running' ? context : null
  } catch {
    return null
  }
}

async function playChime() {
  const context = await ensureAudioRunning()
  if (context) scheduleChime(context)
}

export async function playPhoneRing(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([400, 150, 400])
    } catch {
      // Ignore vibration errors in restricted browsers.
    }
  }
  const context = await ensureAudioRunning()
  if (!context) return false
  schedulePhoneRing(context)
  return true
}

function bindGestureUnlock(onUnlock?: () => void) {
  if (typeof window === 'undefined') return
  if (!unlockBound) {
    unlockBound = true
    const unlock = () => {
      if (!readSoundPreference()) return
      const context = getSharedAudioContext()
      if (context && context.state !== 'running') {
        void context.resume().catch(() => undefined)
      }
    }
    window.addEventListener('pointerdown', unlock, { passive: true })
    window.addEventListener('keydown', unlock, { passive: true })
  }
  if (!onUnlock) return
  const handler = () => {
    const context = getSharedAudioContext()
    if (!context) return
    void context.resume().then(() => {
      if (context.state === 'running') onUnlock()
    }).catch(() => undefined)
  }
  window.addEventListener('pointerdown', handler, { passive: true })
  window.addEventListener('keydown', handler, { passive: true })
  return () => {
    window.removeEventListener('pointerdown', handler)
    window.removeEventListener('keydown', handler)
  }
}

export type Chime = { enabled: boolean; unavailable: boolean; toggle: () => void }

export function useSoundPreference() {
  const enabled = useSyncExternalStore(subscribeSound, readSoundPreference, () => false)
  function toggle() {
    if (!enabled) {
      const context = getSharedAudioContext()
      if (!context) {
        for (const listener of listeners) listener()
        return
      }
      writeSoundPreference(true)
      void playChime()
      return
    }
    writeSoundPreference(false)
  }
  return { enabled, unavailable: audioUnavailable, toggle }
}

/**
 * Loops a phone ringtone (and mobile vibration) every ~2.6s while `active` is true and sound is enabled,
 * stopping immediately when picked up or silenced. Reports `blocked` if browser autoplay prevented sound
 * until the next tap.
 */
export function usePhoneRing(active: boolean) {
  const { enabled } = useSoundPreference()
  const [blocked, setBlocked] = useState(false)

  useEffect(() => {
    if (!active || !enabled) return
    let cancelled = false
    const ringOnce = () => {
      void playPhoneRing().then((ok) => {
        if (!cancelled) setBlocked(!ok)
      })
    }
    ringOnce()
    const timer = window.setInterval(ringOnce, 2_600)
    const unbind = bindGestureUnlock(() => {
      if (!cancelled) {
        setBlocked(false)
        ringOnce()
      }
    })
    return () => {
      cancelled = true
      window.clearInterval(timer)
      unbind?.()
    }
  }, [active, enabled])

  return { enabled, blocked: active && enabled && blocked, unlockAndRing: () => void playPhoneRing().then((ok) => setBlocked(!ok)) }
}

/**
 * Chimes and notifies when a key appears that was not there before (a new order id, a new call, or escalation).
 * Sound defaults ON once unlocked by any tap; desktop alerts still trigger `onArrive` even when muted.
 */
export function useArrivalChime(keys: string[], onArrive?: (freshKeys: string[]) => void): Chime {
  const sound = useSoundPreference()
  const seen = useRef<Set<string> | null>(null)
  const onArriveRef = useRef(onArrive)
  const joined = keys.join('\n')

  useEffect(() => {
    onArriveRef.current = onArrive
  }, [onArrive])

  useEffect(() => {
    bindGestureUnlock()
  }, [])

  useEffect(() => {
    const current = joined ? joined.split('\n') : []
    const fresh = newArrivals(seen.current, current)
    seen.current = new Set([...(seen.current ?? []), ...current])
    if (fresh.length === 0) return
    if (sound.enabled) void playChime()
    onArriveRef.current?.(fresh)
  }, [joined, sound.enabled])

  return sound
}
