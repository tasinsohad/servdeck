// Client components only. The server render knows neither (no Bluetooth, no saved printer), so Bluetooth controls
// appear after hydration, without a mismatch.
import { useSyncExternalStore } from 'react'
import { bluetoothSupported } from './bluetooth'
import {
  DEFAULT_PRINTER_SETTINGS,
  printerSettingsSnapshot,
  subscribePrinterSettings,
  type PrinterSettings,
} from './printer-settings'

const never = () => () => {}

export function useBluetoothSupported(): boolean {
  return useSyncExternalStore(never, bluetoothSupported, () => false)
}

export function usePrinterSettings(): PrinterSettings {
  return useSyncExternalStore(subscribePrinterSettings, printerSettingsSnapshot, () => DEFAULT_PRINTER_SETTINGS)
}
