import { useSyncExternalStore } from 'react'

/** Saved on this kitchen device so reload keeps ticket-station mode and its unique claim id. */
export type StationSettings = { enabled: boolean; deviceId: string }

export const STATION_STORAGE_KEY = 'servdeck:ticket-station'
export const DEFAULT_STATION_SETTINGS: StationSettings = Object.freeze({ enabled: false, deviceId: '' })

const listeners = new Set<() => void>()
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
    return storage()?.getItem(STATION_STORAGE_KEY) ?? null
  } catch {
    return null
  }
}

function parse(raw: string | null): StationSettings {
  if (!raw) return DEFAULT_STATION_SETTINGS
  try {
    const val: unknown = JSON.parse(raw)
    if (typeof val !== 'object' || val === null || Array.isArray(val)) return DEFAULT_STATION_SETTINGS
    const { enabled, deviceId } = val as Record<string, unknown>
    if (typeof enabled !== 'boolean' || typeof deviceId !== 'string') return DEFAULT_STATION_SETTINGS
    return { enabled, deviceId: deviceId.slice(0, 64) }
  } catch {
    return DEFAULT_STATION_SETTINGS
  }
}

function makeDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `station-${Math.random().toString(36).slice(2, 10)}`
}

export function loadStationSettings(): StationSettings {
  return { ...parse(readRaw()) }
}

export function saveStationSettings(next: { enabled: boolean; deviceId?: string }): StationSettings {
  const existing = parse(readRaw())
  const deviceId = (next.deviceId ?? existing.deviceId) || makeDeviceId()
  const saved: StationSettings = { enabled: next.enabled, deviceId: deviceId.slice(0, 64) }
  const raw = JSON.stringify(saved)
  try {
    const store = storage()
    if (!store) throw new Error('no storage')
    store.setItem(STATION_STORAGE_KEY, raw)
    memory = null
  } catch {
    memory = raw
  }
  for (const listener of listeners) listener()
  return saved
}

export function subscribeStationSettings(callback: () => void): () => void {
  listeners.add(callback)
  const onStorage = (event: StorageEvent) => {
    if (event.key === STATION_STORAGE_KEY) callback()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(callback)
    window.removeEventListener('storage', onStorage)
  }
}

let snapshotRaw: string | null | undefined
let snapshot: StationSettings = DEFAULT_STATION_SETTINGS

export function stationSettingsSnapshot(): StationSettings {
  const raw = readRaw()
  if (raw !== snapshotRaw) {
    snapshotRaw = raw
    snapshot = parse(raw)
  }
  return snapshot
}

const serverSnapshot = (): StationSettings => DEFAULT_STATION_SETTINGS

export function useStationSettings(): StationSettings {
  return useSyncExternalStore(subscribeStationSettings, stationSettingsSnapshot, serverSnapshot)
}
