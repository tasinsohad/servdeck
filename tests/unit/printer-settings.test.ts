import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Module = typeof import('@/lib/print/printer-settings')

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  }
}

let mod: Module

beforeEach(async () => {
  vi.resetModules()
  mod = await import('@/lib/print/printer-settings')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const DEFAULTS = { deviceId: null, deviceName: null, paper: 80 }

describe('printer settings', () => {
  it('defaults when nothing is stored', () => {
    vi.stubGlobal('window', { localStorage: fakeStorage() })
    expect(mod.loadPrinterSettings()).toEqual(DEFAULTS)
  })

  it('defaults outside the browser', () => {
    expect(mod.loadPrinterSettings()).toEqual(DEFAULTS)
  })

  it('defaults when storage throws', () => {
    vi.stubGlobal('window', {
      get localStorage(): never {
        throw new Error('SecurityError')
      },
    })
    expect(mod.loadPrinterSettings()).toEqual(DEFAULTS)
    const blocked = fakeStorage()
    blocked.getItem = () => {
      throw new Error('blocked')
    }
    vi.stubGlobal('window', { localStorage: blocked })
    expect(mod.loadPrinterSettings()).toEqual(DEFAULTS)
  })

  it('saves under servdeck:printer and loads it back', () => {
    const storage = fakeStorage()
    vi.stubGlobal('window', { localStorage: storage })
    const settings = { deviceId: 'abc==', deviceName: 'MPT-II', paper: 58 } as const
    mod.savePrinterSettings(settings)
    expect(JSON.parse(storage.map.get('servdeck:printer')!)).toEqual(settings)
    expect(mod.loadPrinterSettings()).toEqual(settings)
  })

  it.each([
    ['not json', '{oops'],
    ['wrong paper', JSON.stringify({ deviceId: 'a', deviceName: 'b', paper: 72 })],
    ['wrong id type', JSON.stringify({ deviceId: 5, deviceName: 'b', paper: 58 })],
    ['missing fields', JSON.stringify({ paper: 58 })],
    ['an array', '[]'],
    ['null', 'null'],
  ])('falls back to defaults for an invalid stored value (%s)', (_label, raw) => {
    vi.stubGlobal('window', { localStorage: fakeStorage({ 'servdeck:printer': raw }) })
    expect(mod.loadPrinterSettings()).toEqual(DEFAULTS)
  })

  it('keeps the choice for this page when storage refuses to save', () => {
    const storage = fakeStorage()
    storage.setItem = () => {
      throw new Error('QuotaExceededError')
    }
    vi.stubGlobal('window', { localStorage: storage })
    const settings = { deviceId: 'x', deviceName: 'Printer', paper: 58 } as const
    expect(() => mod.savePrinterSettings(settings)).not.toThrow()
    expect(mod.loadPrinterSettings()).toEqual(settings)
  })

  it('tells subscribers about a save and keeps a stable snapshot between saves', () => {
    vi.stubGlobal('window', { localStorage: fakeStorage(), addEventListener: () => {}, removeEventListener: () => {} })
    const calls: number[] = []
    const unsubscribe = mod.subscribePrinterSettings(() => calls.push(1))
    const first = mod.printerSettingsSnapshot()
    expect(mod.printerSettingsSnapshot()).toBe(first)
    mod.savePrinterSettings({ deviceId: 'd', deviceName: 'n', paper: 80 })
    expect(calls).toHaveLength(1)
    const second = mod.printerSettingsSnapshot()
    expect(second).not.toBe(first)
    expect(second).toEqual({ deviceId: 'd', deviceName: 'n', paper: 80 })
    unsubscribe()
    mod.savePrinterSettings(DEFAULTS as never)
    expect(calls).toHaveLength(1)
  })
})
