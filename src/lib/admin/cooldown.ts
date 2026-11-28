/**
 * A light per-key cooldown kept in this server instance's memory (e.g. one "Test connection" per admin every few
 * seconds). Not a security boundary: several instances each keep their own; it only stops accidental hammering.
 */
export function createCooldown(ms: number) {
  const last = new Map<string, number>()
  return {
    /** True (and the clock restarts) when `key` may go now; false while it is still cooling down. */
    take(key: string, now: number = Date.now()): boolean {
      const previous = last.get(key)
      if (previous !== undefined && now - previous < ms) return false
      last.set(key, now)
      // Forget old entries so the map stays small.
      for (const [other, at] of last) if (now - at >= ms) last.delete(other)
      return true
    },
  }
}
