import { useCallback, useSyncExternalStore } from 'react'

/**
 * The current time rounded down to `intervalMs`, re-rendering every interval. Null on the server and
 * during hydration, so server and client HTML match (render a placeholder for null).
 */
export function useNow(intervalMs: number): number | null {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const timer = setInterval(onChange, intervalMs)
      return () => clearInterval(timer)
    },
    [intervalMs],
  )
  return useSyncExternalStore(
    subscribe,
    () => Math.floor(Date.now() / intervalMs) * intervalMs,
    () => null,
  )
}
