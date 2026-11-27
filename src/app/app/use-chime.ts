import { useEffect, useRef, useState } from 'react'
import { newArrivals } from '@/lib/orders/status'

type AudioContextConstructor = new () => AudioContext

/** A new AudioContext, or null where Web Audio is missing or refuses to start (older iOS Safari only has webkitAudioContext). */
function createAudioContext(): AudioContext | null {
  try {
    const scope = window as typeof window & { webkitAudioContext?: AudioContextConstructor }
    const Context: AudioContextConstructor | undefined = scope.AudioContext ?? scope.webkitAudioContext
    return Context ? new Context() : null
  } catch {
    return null
  }
}

/** A short two-note chime. If the browser refuses to play it, the screen still shows what arrived. */
function chime(context: AudioContext) {
  try {
    for (const [offset, frequency] of [
      [0, 880],
      [0.18, 1175],
    ] as const) {
      const start = context.currentTime + offset
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = 'sine'
      oscillator.frequency.value = frequency
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(0.3, start + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35)
      oscillator.connect(gain).connect(context.destination)
      oscillator.start(start)
      oscillator.stop(start + 0.4)
    }
  } catch {
    // A closed or suspended context: no sound this time.
  }
}

export type Chime = { enabled: boolean; unavailable: boolean; toggle: () => void }

/**
 * Chimes when a key appears that was not there before (a new order id, a new call, another escalation).
 * Browsers only allow audio after a user gesture, so sound starts off and "Enable sound" creates the
 * AudioContext (and plays one chime to confirm it works).
 */
export function useArrivalChime(keys: string[]): Chime {
  const [enabled, setEnabled] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const audio = useRef<AudioContext | null>(null)
  const seen = useRef<Set<string> | null>(null)
  const joined = keys.join(' ')

  useEffect(() => {
    return () => {
      void audio.current?.close().catch(() => undefined)
      audio.current = null
    }
  }, [])

  useEffect(() => {
    const current = joined ? joined.split(' ') : []
    const fresh = newArrivals(seen.current, current)
    seen.current = new Set([...(seen.current ?? []), ...current])
    if (fresh.length > 0 && enabled && audio.current) chime(audio.current)
  }, [joined, enabled])

  function toggle() {
    if (!enabled) {
      audio.current ??= createAudioContext()
      if (!audio.current) {
        setUnavailable(true)
        return
      }
      void audio.current.resume().catch(() => undefined)
      chime(audio.current)
    }
    setEnabled(!enabled)
  }

  return { enabled, unavailable, toggle }
}
