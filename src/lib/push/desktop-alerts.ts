'use client'

const shownTags = new Set<string>()

export type DesktopAlertPayload = {
  title: string
  body: string
  tag: string
  url: string
}

export function desktopAlertPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported'
  return Notification.permission
}

export async function requestDesktopAlerts(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported'
  const permission = await Notification.requestPermission()
  if (permission === 'granted' && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => undefined)
  }
  return permission
}

/**
 * Shows an OS/desktop notification using the active Service Worker when available, falling back
 * to the in-page Notification API so desktop browsers still alert even when Web Push is unavailable.
 * Deduplicates within the browser session by tag (re-using server push tags avoids double banners).
 */
export async function notifyDesktop(
  { title, body, tag, url }: DesktopAlertPayload,
  options: { dedupe?: boolean } = {},
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false
  if (Notification.permission !== 'granted') return false
  if (options.dedupe !== false) {
    if (shownTags.has(tag)) return false
    shownTags.add(tag)
  }

  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration('/').catch(() => undefined)
      if (registration?.active && typeof registration.showNotification === 'function') {
        const isCall = tag.startsWith('help-')
        const swOptions: NotificationOptions & { renotify?: boolean; vibrate?: number[] } = {
          body,
          tag,
          renotify: true,
          requireInteraction: isCall,
          vibrate: isCall ? [500, 200, 500, 200, 500] : [200, 100, 200],
          icon: '/icon-192.png',
          badge: '/icon-192.png',
          data: { url },
        }
        await registration.showNotification(title, swOptions)
        return true
      }
    }
  } catch {
    // Fall back to window.Notification if the active registration cannot show notifications.
  }

  try {
    const notification = new Notification(title, {
      body,
      tag,
      icon: '/icon-192.png',
    })
    notification.onclick = () => {
      window.focus()
      if (url && window.location.pathname !== url) {
        window.location.assign(url)
      }
      notification.close()
    }
    return true
  } catch {
    return false
  }
}
