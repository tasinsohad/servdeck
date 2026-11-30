export type UsageEventKind = 'page_view' | 'tap' | 'print' | 'error' | 'slow'

export type UsageActor = 'staff' | 'guest'

export type UsageEventInput = {
  kind: UsageEventKind
  name: string
  path: string
  props?: Record<string, string | number | boolean | null>
}

export type TrackerContext = {
  restaurantId: string
  actor: UsageActor
  visitId: string
  guestSessionId?: string | null
}

const MAX_BATCH = 30
const LABEL_MAX = 60

/** Strips whitespace/control characters, emails, and BD mobile numbers from tracked tap labels. */
export function sanitizeLabel(value: string | null | undefined, maxLen = LABEL_MAX): string {
  if (!value) return ''
  return value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/\b(?:\+?880|0)1[3-9]\d{8}\b/g, '[phone]')
    .trim()
    .slice(0, maxLen)
}

/** Never read values from form inputs, textareas, selects, or elements flagged with data-no-track. */
export function isTrackableElement(el: Element | null): Element | null {
  if (!el || typeof el.closest !== 'function') return null
  if (el.closest('input, textarea, select, [contenteditable="true"], [data-no-track]')) return null
  const target = el.closest('[data-track], button, a')
  if (!target || target.closest('[data-no-track]')) return null
  return target
}

/** Extracts a safe, anonymized tap event from a clicked DOM element. */
export function tapEventFromTarget(el: Element | null, path: string): UsageEventInput | null {
  const target = isTrackableElement(el)
  if (!target) return null
  const raw =
    target.getAttribute('data-track') ||
    target.getAttribute('aria-label') ||
    target.textContent ||
    ''
  const name = sanitizeLabel(raw)
  if (!name) return null
  return { kind: 'tap', name, path: sanitizePath(path) }
}

export function sanitizePath(path: string | null | undefined): string {
  const p = (path ?? '/').split('?')[0].split('#')[0].trim() || '/'
  if (p.startsWith('/t/')) return '/t/[qr]'
  if (p.startsWith('/p/')) return '/p/[code]'
  return p.slice(0, 200)
}

export function pageNameFromPath(path: string, actor: UsageActor): string {
  const p = sanitizePath(path)
  if (actor === 'guest') {
    if (p.includes('/bill')) return 'Bill'
    return 'Menu'
  }
  if (p === '/app' || p === '/app/') return 'Home'
  if (p.startsWith('/app/live')) return 'Live'
  if (p.startsWith('/app/kitchen')) return 'Kitchen'
  if (p.startsWith('/app/tables/qr')) return 'QR Designer'
  if (p.startsWith('/app/tables/print')) return 'Print QRs'
  if (p.startsWith('/app/tables')) return 'Tables'
  if (p.startsWith('/app/menu')) return 'Menu editor'
  if (p.startsWith('/app/staff')) return 'Staff'
  if (p.startsWith('/app/settings/subscription')) return 'Subscription'
  if (p.startsWith('/app/settings')) return 'Settings'
  if (p.startsWith('/app/printer')) return 'Printer'
  return p.slice(0, 60)
}

export class UsageBatcher {
  private queue: UsageEventInput[] = []
  private ctx: TrackerContext | null = null
  private sender: (payload: string, beacon: boolean) => void

  constructor(sender: (payload: string, beacon: boolean) => void) {
    this.sender = sender
  }

  setContext(ctx: TrackerContext | null) {
    this.ctx = ctx
  }

  getContext(): TrackerContext | null {
    return this.ctx
  }

  pendingCount(): number {
    return this.queue.length
  }

  push(event: UsageEventInput) {
    if (!this.ctx) return
    const name = sanitizeLabel(event.name, 120)
    const path = sanitizePath(event.path)
    if (!name || !path) return
    this.queue.push({ kind: event.kind, name, path, props: event.props })
    if (this.queue.length >= MAX_BATCH) {
      this.flush(false)
    }
  }

  flush(beacon = false) {
    if (!this.ctx || this.queue.length === 0) return
    const batch = this.queue.splice(0, MAX_BATCH)
    const body = JSON.stringify({
      restaurantId: this.ctx.restaurantId,
      actor: this.ctx.actor,
      visitId: this.ctx.visitId,
      guestSessionId: this.ctx.guestSessionId ?? null,
      events: batch,
    })
    this.sender(body, beacon)
  }
}

function defaultSender(payload: string, beacon: boolean) {
  if (typeof window === 'undefined') return
  if (beacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    const ok = navigator.sendBeacon('/api/usage', new Blob([payload], { type: 'application/json' }))
    if (ok) return
  }
  void fetch('/api/usage', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: payload,
    keepalive: true,
  }).catch(() => undefined)
}

export const usageBatcher = new UsageBatcher(defaultSender)

/** Enqueues a usage event (`print`, `error`, `tap`, `slow`) into the active tracker batcher. */
export function trackUsageEvent(event: Omit<UsageEventInput, 'path'> & { path?: string }) {
  const path =
    event.path ?? (typeof window !== 'undefined' ? window.location.pathname : '/')
  usageBatcher.push({ ...event, path })
}
