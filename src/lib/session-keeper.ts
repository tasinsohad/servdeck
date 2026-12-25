export const RETRY_MS = 30_000

/**
 * Asks /auth/renew for a renewal when it is due, and again when a sleeping phone wakes up or comes back online.
 * Returns a function that stops it.
 */
export function keepSession(renewInSeconds: number): () => void {
  let dueAt = Date.now() + renewInSeconds * 1000
  let timer: ReturnType<typeof setTimeout> | undefined
  let busy = false
  let stopped = false

  async function check() {
    if (busy || stopped) return
    clearTimeout(timer)
    if (Date.now() >= dueAt) {
      busy = true
      try {
        const response = await fetch('/auth/renew', { method: 'POST' })
        const renewIn = response.ok ? ((await response.json()) as { renewIn: number | null }).renewIn : 0
        // Signed out meanwhile: the next page load shows the login.
        if (renewIn === null) stopped = true
        dueAt = Date.now() + (renewIn ? renewIn * 1000 : RETRY_MS)
      } catch {
        dueAt = Date.now() + RETRY_MS // offline
      }
      busy = false
      if (stopped) return
    }
    timer = setTimeout(check, Math.max(0, dueAt - Date.now()))
  }

  const wake = () => {
    if (document.visibilityState === 'visible') void check()
  }
  document.addEventListener('visibilitychange', wake)
  window.addEventListener('online', wake)
  void check()
  return () => {
    stopped = true
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', wake)
    window.removeEventListener('online', wake)
  }
}
