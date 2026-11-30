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
    await expect(bridge.syncWaiterShiftService(true, 'On shift')).resolves.toBeUndefined()
    await expect(bridge.notifyNative({ title: 'Test', body: 'Body', tag: 'help-1', url: '/app/live' })).resolves.toBe(false)
  })
})
