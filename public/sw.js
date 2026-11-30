// Servdeck staff service worker: shows Web Push notifications and opens live tables when one is tapped.
// It has no fetch handler, so it never caches or serves pages.

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

// Payload: { title, body, tag, url } (src/lib/push/messages.ts). A later push with the same tag replaces the
// earlier notification, so an escalation updates its call's notification instead of stacking another one.
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'Servdeck'
  const tag = typeof data.tag === 'string' && data.tag ? data.tag : undefined
  const url = typeof data.url === 'string' && data.url.startsWith('/app') ? data.url : '/app/live'
  const isCall = Boolean(tag && tag.startsWith('help-'))
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === 'string' ? data.body : '',
      tag,
      renotify: Boolean(tag), // a replaced notification alerts again
      requireInteraction: isCall,
      vibrate: isCall ? [500, 200, 500, 200, 500] : [200, 100, 200],
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const path =
    event.notification.data && typeof event.notification.data.url === 'string' ? event.notification.data.url : '/app/live'
  const target = new URL(path, self.location.origin)
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of windows) {
        const url = new URL(client.url)
        if (url.origin === target.origin && url.pathname.startsWith('/app')) {
          await client.focus()
          if (url.pathname !== target.pathname && 'navigate' in client) {
            await client.navigate(target.href).catch(() => undefined)
          }
          return
        }
      }
      await self.clients.openWindow(target.href)
    })(),
  )
})
