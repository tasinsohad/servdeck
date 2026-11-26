// A tiny localStorage-backed store for useSyncExternalStore. Storage can be unavailable (private
// mode, blocked site data): every access is guarded and an in-memory copy keeps the cart working
// until the page is closed.
const memory = new Map<string, string>()
const listeners = new Set<() => void>()

export function subscribeCart(listener: () => void): () => void {
  listeners.add(listener)
  window.addEventListener('storage', listener) // another tab changed the cart
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

export function readCartRaw(key: string): string | null {
  try {
    // null means the key is genuinely absent (e.g. cleared in another tab): do not resurrect the memory copy
    return window.localStorage.getItem(key)
  } catch {
    return memory.get(key) ?? null // storage blocked: use the in-memory copy
  }
}

export function writeCartRaw(key: string, value: string): void {
  memory.set(key, value)
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // storage blocked or full: the in-memory copy still works
  }
  listeners.forEach((listener) => listener())
}
