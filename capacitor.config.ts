import type { CapacitorConfig } from '@capacitor/cli'

/** The live site. mobile/www/index.html and offline.html link to it too. */
const LIVE_URL = 'https://www.servdeck.xyz'

// CAPACITOR_SERVER_URL is only for trying the app against another server (a computer on the same Wi-Fi, the emulator).
// It must be the address the site really runs on: after a redirect to another host the app opens the phone's browser,
// and pages there cannot ring or show alerts.
const serverUrl = new URL(process.env.CAPACITOR_SERVER_URL?.trim() || LIVE_URL).origin

const config: CapacitorConfig = {
  appId: 'app.servdeck.staff',
  appName: 'Servdeck',
  webDir: 'mobile/www',
  server: {
    url: serverUrl,
    appStartPath: '/app',
    errorPath: 'offline.html',
    ...(serverUrl.startsWith('http://') ? { cleartext: true } : {}),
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
