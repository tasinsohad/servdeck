import type { MetadataRoute } from 'next'

/** The staff app installs to the home screen; on iPhone that is required for Web Push (iOS 16.4+). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Servdeck',
    short_name: 'Servdeck',
    description: 'Servdeck staff app: kitchen board, live tables and help calls.',
    id: '/app',
    start_url: '/app',
    scope: '/app',
    display: 'standalone',
    background_color: '#F8FAFC',
    theme_color: '#0F172A',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
