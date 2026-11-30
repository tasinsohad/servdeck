'use client'

import { Capacitor, registerPlugin } from '@capacitor/core'

export interface ServdeckRingerNativePlugin {
  startRing(options: {
    title: string
    body: string
    callId?: string
    callKey?: string
    pickUpLabel?: string
    silenceLabel?: string
    notify?: boolean
  }): Promise<void>
  stopRing(): Promise<void>
  syncSilencedKeys(options: { keys: string[] }): Promise<void>
  getHandledCallIds(): Promise<{ ids: string[] }>
  startShiftService(options: { label?: string; serverUrl?: string }): Promise<{ started: boolean; reason?: string }>
  stopShiftService(): Promise<void>
  getMobileReadiness(): Promise<{ batteryUnrestricted: boolean; fullScreenCallAllowed: boolean }>
  requestUnrestrictedBattery(options?: { onlyOnce?: boolean }): Promise<{ ignoring: boolean }>
  requestFullScreenCallPermission(): Promise<{ allowed: boolean }>
  setServerUrl(options: { url: string }): Promise<void>
  getServerConfig(): Promise<{ serverUrl: string; savedServerUrl: string; isNative: boolean }>
}

const HELP_CALL_CHANNEL_ID = 'servdeck_help_calls'

let cachedRinger: ServdeckRingerNativePlugin | null = null

function getRingerPlugin(): ServdeckRingerNativePlugin | null {
  if (!isNativeApp()) return null
  if (!cachedRinger) {
    cachedRinger = registerPlugin<ServdeckRingerNativePlugin>('ServdeckRinger')
  }
  return cachedRinger
}

export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return Capacitor.isNativePlatform()
  } catch {
    return false
  }
}

export function getNativePlatform(): 'android' | 'ios' | 'web' {
  if (!isNativeApp()) return 'web'
  const platform = Capacitor.getPlatform()
  return platform === 'android' || platform === 'ios' ? platform : 'web'
}

export async function startNativeRing(options: {
  title: string
  body: string
  callId?: string
  callKey?: string
  pickUpLabel?: string
  silenceLabel?: string
  notify?: boolean
}): Promise<boolean> {
  const plugin = getRingerPlugin()
  if (!plugin) return false
  try {
    await plugin.startRing(options)
    return true
  } catch {
    return false
  }
}

export async function stopNativeRing(): Promise<void> {
  const plugin = getRingerPlugin()
  if (!plugin) return
  try {
    await plugin.stopRing()
  } catch {
    // Ignore cleanup errors when native view is tearing down.
  }
}

export async function syncNativeSilencedKeys(keys: string[]): Promise<void> {
  const plugin = getRingerPlugin()
  if (!plugin) return
  try {
    await plugin.syncSilencedKeys({ keys })
  } catch {
    // Best-effort sync with background call poller.
  }
}

export async function getNativeHandledCallIds(): Promise<string[]> {
  const plugin = getRingerPlugin()
  if (!plugin) return []
  try {
    const res = await plugin.getHandledCallIds()
    return Array.isArray(res.ids) ? res.ids : []
  } catch {
    return []
  }
}

export async function syncWaiterShiftService(
  enabled: boolean,
  options: { label?: string; serverUrl?: string } = {},
): Promise<void> {
  const plugin = getRingerPlugin()
  if (!plugin) return
  try {
    if (enabled) {
      await plugin.startShiftService({
        label: options.label,
        serverUrl: options.serverUrl,
      })
    } else {
      await plugin.stopShiftService()
    }
  } catch {
    // Shift wake service is best-effort on platforms that support it.
  }
}

export type MobileReadiness = {
  notifications: NativeNotificationState
  batteryUnrestricted: boolean
  fullScreenCallAllowed: boolean
}

export async function getMobileReadiness(): Promise<MobileReadiness> {
  if (!isNativeApp()) {
    return { notifications: 'denied', batteryUnrestricted: true, fullScreenCallAllowed: true }
  }
  const notifications = await nativeNotificationStatus()
  const plugin = getRingerPlugin()
  if (!plugin) {
    return { notifications, batteryUnrestricted: true, fullScreenCallAllowed: true }
  }
  try {
    const native = await plugin.getMobileReadiness()
    return {
      notifications,
      batteryUnrestricted: native.batteryUnrestricted,
      fullScreenCallAllowed: native.fullScreenCallAllowed,
    }
  } catch {
    return { notifications, batteryUnrestricted: true, fullScreenCallAllowed: true }
  }
}

export async function requestUnrestrictedBattery(onlyOnce = false): Promise<boolean> {
  const plugin = getRingerPlugin()
  if (!plugin) return true
  try {
    const res = await plugin.requestUnrestrictedBattery({ onlyOnce })
    return res.ignoring
  } catch {
    return false
  }
}

export async function requestFullScreenCallPermission(): Promise<boolean> {
  const plugin = getRingerPlugin()
  if (!plugin) return true
  try {
    const res = await plugin.requestFullScreenCallPermission()
    return res.allowed
  } catch {
    return false
  }
}

export async function ensureWaiterBackgroundAccess(): Promise<void> {
  if (!isNativeApp()) return
  const status = await nativeNotificationStatus()
  if (status === 'prompt') {
    await requestNativeNotifications()
    // Allow Android's permission dialog transition to finish before opening the battery dialog.
    await new Promise((resolve) => setTimeout(resolve, 450))
  }
  if (getNativePlatform() === 'android') {
    await requestUnrestrictedBattery(true)
  }
}

export async function keepScreenAwake(enabled: boolean): Promise<void> {
  if (!isNativeApp()) return
  try {
    const { KeepAwake } = await import('@capacitor-community/keep-awake')
    if (enabled) {
      await KeepAwake.keepAwake()
    } else {
      await KeepAwake.allowSleep()
    }
  } catch {
    // Ignore on platforms where KeepAwake cannot run.
  }
}

export type NativeNotificationState = 'granted' | 'denied' | 'prompt'

export async function nativeNotificationStatus(): Promise<NativeNotificationState> {
  if (!isNativeApp()) return 'denied'
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    const { display } = await LocalNotifications.checkPermissions()
    if (display === 'granted') return 'granted'
    if (display === 'denied') return 'denied'
    return 'prompt'
  } catch {
    return 'prompt'
  }
}

export async function requestNativeNotifications(): Promise<NativeNotificationState> {
  if (!isNativeApp()) return 'denied'
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    const { display } = await LocalNotifications.requestPermissions()
    if (getNativePlatform() === 'android') {
      await LocalNotifications.createChannel({
        id: HELP_CALL_CHANNEL_ID,
        name: 'Table calls',
        description: 'Continuous ringtone and lock-screen alert when a table calls a waiter.',
        importance: 5,
        sound: 'servdeck_ring.wav',
        vibration: true,
        visibility: 1,
      }).catch(() => undefined)
    }
    if (display === 'granted') return 'granted'
    if (display === 'denied') return 'denied'
    return 'prompt'
  } catch {
    return 'denied'
  }
}

function hashTagToId(tag: string): number {
  let hash = 2166136261
  for (let i = 0; i < tag.length; i++) {
    hash ^= tag.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return Math.abs(hash) % 2_000_000_000 || 1
}

export async function notifyNative(payload: {
  title: string
  body: string
  tag: string
  url: string
}): Promise<boolean> {
  if (!isNativeApp()) return false
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    const { display } = await LocalNotifications.checkPermissions()
    if (display !== 'granted') return false
    const isCall = payload.tag.startsWith('help-')
    await LocalNotifications.schedule({
      notifications: [
        {
          id: hashTagToId(payload.tag),
          title: payload.title,
          body: payload.body,
          sound: 'servdeck_ring.wav',
          channelId: isCall ? HELP_CALL_CHANNEL_ID : undefined,
          extra: { url: payload.url },
        },
      ],
    })
    return true
  } catch {
    return false
  }
}

export async function listenNotificationTaps(onNavigate: (url: string) => void): Promise<() => void> {
  if (!isNativeApp()) return () => {}
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    const handle = await LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
      const target = event.notification.extra?.url
      if (typeof target === 'string' && target.startsWith('/')) {
        onNavigate(target)
      }
    })
    return () => {
      void handle.remove().catch(() => undefined)
    }
  } catch {
    return () => {}
  }
}
