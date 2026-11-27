import { useEffect, useRef, useSyncExternalStore } from 'react'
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
    return window.localStorage.getItem(SOUND_STORAGE_KEY) === '1'
  } catch {
    return false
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

async function playChime() {
  const context = getSharedAudioContext()
  if (!context) return
  try {
    if (context.state !== 'running') {
      await context.resume()
    }
    if (context.state === 'running') {
      scheduleChime(context)
    }
  } catch {
    // Browser blocked autoplay before user gesture; passive unlock listener handles next interaction.
  }
}

function bindGestureUnlock() {
  if (typeof window === 'undefined' || unlockBound) return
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

export type Chime = { enabled: boolean; unavailable: boolean; toggle: () => void }

/**
 * Chimes and notifies when a key appears that was not there before (a new order id, a new call, or escalation).
 * Sound preference persists across page transitions and reloads; desktop alerts still trigger `onArrive` even
 * when sound is muted or waiting for an initial gesture.
 */
export function useArrivalChime(keys: string[], onArrive?: (freshKeys: string[]) => void): Chime {
  const enabled = useSyncExternalStore(subscribeSound, readSoundPreference, () => false)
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
    if (enabled) void playChime()
    onArriveRef.current?.(fresh)
  }, [joined, enabled])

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
