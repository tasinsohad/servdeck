import { afterEach, describe, expect, it, vi } from 'vitest'

describe('native-bridge (web browser fallback)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.resetModules()
  })

  it('reports web platform cleanly outside Capacitor native runtime', async () => {
    const bridge = await import('@/lib/mobile/native-bridge')
    expect(bridge.isNativeApp()).toBe(false)
    expect(bridge.getNativePlatform()).toBe('web')
    await expect(bridge.startNativeRing({ title: 'Incoming call', body: 'Table T1' })).resolves.toBe(false)
    await expect(bridge.stopNativeRing()).resolves.toBeUndefined()
    await expect(bridge.syncWaiterShiftService(true, { label: 'On shift', serverUrl: 'https://example.com' })).resolves.toBeUndefined()
    await expect(bridge.syncNativeSilencedKeys(['call-1:0'])).resolves.toBeUndefined()
    await expect(bridge.ensureWaiterBackgroundAccess()).resolves.toBeUndefined()
    await expect(bridge.getMobileReadiness()).resolves.toEqual({
      notifications: 'denied',
      batteryUnrestricted: true,
      fullScreenCallAllowed: true,
    })
    await expect(bridge.requestUnrestrictedBattery(false)).resolves.toBe(true)
    await expect(bridge.requestFullScreenCallPermission()).resolves.toBe(true)
    await expect(bridge.notifyNative({ title: 'Test', body: 'Body', tag: 'help-1', url: '/app/live' })).resolves.toBe(false)
  })
})
