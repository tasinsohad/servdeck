import type { CapacitorConfig } from '@capacitor/cli'

function normalizeOrigin(raw: string | undefined): string | undefined {
  const value = raw?.trim()
  if (!value) return undefined
  try {
    return new URL(value).origin
  } catch {
    return undefined
  }
}

const serverUrl = normalizeOrigin(process.env.CAPACITOR_SERVER_URL)

const config: CapacitorConfig = {
  appId: 'app.servdeck.staff',
  appName: 'Servdeck',
  webDir: 'mobile/www',
  server: serverUrl
    ? {
        url: serverUrl,
        errorPath: 'offline.html',
        ...(serverUrl.startsWith('http://') ? { cleartext: true } : {}),
      }
    : {
        androidScheme: 'https',
        errorPath: 'offline.html',
      },
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
  ios: {
    contentInset: 'automatic',
    scrollEnabled: true,
  },
  plugins: {
    LocalNotifications: {
      iconColor: '#0F172A',
      sound: 'servdeck_ring.wav',
    },
  },
}

export default config
