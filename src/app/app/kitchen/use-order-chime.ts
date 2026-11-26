import { useEffect, useRef, useState } from 'react'
import { newArrivals } from '@/lib/orders/status'

/** A short two-note chime. */
function chime(context: AudioContext) {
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
}

/**
 * Chimes when a new order id appears. Browsers only allow audio after a user gesture, so sound starts
 * off and the "Enable sound" click creates the AudioContext (and plays one chime to confirm it works).
 */
export function useOrderChime(newOrderIds: string[]) {
  const [enabled, setEnabled] = useState(false)
  const audio = useRef<AudioContext | null>(null)
  const seen = useRef<Set<string> | null>(null)
  const ids = newOrderIds.join(' ')

  useEffect(() => {
    const current = ids ? ids.split(' ') : []
    const fresh = newArrivals(seen.current, current)
    seen.current = new Set([...(seen.current ?? []), ...current])
    if (fresh.length > 0 && enabled && audio.current) chime(audio.current)
  }, [ids, enabled])

  function toggle() {
    if (!enabled) {
      audio.current ??= new AudioContext()
      void audio.current.resume()
      chime(audio.current)
    }
    setEnabled(!enabled)
  }

  return { enabled, toggle }
}
