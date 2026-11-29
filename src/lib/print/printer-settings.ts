/**
 * The receipt printer paired on this device (phone or tablet), kept in the browser: each device pairs its own.
 * Storage can be missing or blocked (private mode, strict settings), so every access is guarded; a save that storage
 * refuses still holds for this page.
 */
export type PrinterSettings = { deviceId: string | null; deviceName: string | null; paper: 58 | 80 }

export const PRINTER_STORAGE_KEY = 'servdeck:printer'
export const DEFAULT_PRINTER_SETTINGS: PrinterSettings = Object.freeze({ deviceId: null, deviceName: null, paper: 80 })

const listeners = new Set<() => void>()
// Set only when storage refused a save; it wins over storage until a save goes through.
let memory: string | null = null

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : (window.localStorage ?? null)
  } catch {
    return null
  }
}

function readRaw(): string | null {
  if (memory !== null) return memory
  try {
    return storage()?.getItem(PRINTER_STORAGE_KEY) ?? null
  } catch {
    return null
  }
}

const isText = (value: unknown) => value === null || typeof value === 'string'

function parse(raw: string | null): PrinterSettings {
  if (raw === null) return DEFAULT_PRINTER_SETTINGS
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return DEFAULT_PRINTER_SETTINGS
    const { deviceId, deviceName, paper } = value as Record<string, unknown>
    if (!isText(deviceId) || !isText(deviceName) || (paper !== 58 && paper !== 80)) return DEFAULT_PRINTER_SETTINGS
    return { deviceId: deviceId as string | null, deviceName: deviceName as string | null, paper }
  } catch {
    return DEFAULT_PRINTER_SETTINGS
  }
}

export function loadPrinterSettings(): PrinterSettings {
  return { ...parse(readRaw()) }
}

export function savePrinterSettings(settings: PrinterSettings): void {
  const raw = JSON.stringify({ deviceId: settings.deviceId, deviceName: settings.deviceName, paper: settings.paper })
  try {
    const store = storage()
    if (!store) throw new Error('no storage')
    store.setItem(PRINTER_STORAGE_KEY, raw)
    memory = null
  } catch {
    memory = raw
  }
  for (const listener of listeners) listener()
}

/** For useSyncExternalStore: saves on this page and in other tabs. */
export function subscribePrinterSettings(callback: () => void): () => void {
  listeners.add(callback)
  const onStorage = (event: StorageEvent) => {
    if (event.key === PRINTER_STORAGE_KEY) callback()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(callback)
    window.removeEventListener('storage', onStorage)
  }
}

let snapshotRaw: string | null | undefined
let snapshot: PrinterSettings = DEFAULT_PRINTER_SETTINGS

/** The current settings, the same object until they change (useSyncExternalStore compares by identity). */
export function printerSettingsSnapshot(): PrinterSettings {
  const raw = readRaw()
  if (raw !== snapshotRaw) {
    snapshotRaw = raw
    snapshot = parse(raw)
  }
  return snapshot
}
