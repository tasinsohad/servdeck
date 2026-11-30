/// <reference types="web-bluetooth" />
// Web Bluetooth (Chrome on Android, and desktop Chrome/Edge). Browser only: import this from client components.
import { withTimeout } from './timeout'

/**
 * The GATT services cheap Bluetooth receipt printers write through. Web Bluetooth only opens services listed when the
 * printer is chosen, so these must be listed at pairing (and when choosing again):
 * 0x18f0 (most 58/80 mm ESC/POS printers, characteristic 0x2af1), e7810a71-… (a common printer module), 0xff00
 * (characteristic 0xff02) and 0xffe0 (the HM-10 style serial module, characteristic 0xffe1).
 */
export const PRINTER_SERVICES: BluetoothServiceUUID[] = [0x18f0, 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', 0xff00, 0xffe0]

/** Bytes per write: under the 182-byte payload a BLE 4.2+ link allows at a 185-byte MTU, and what most printers take. */
export const CHUNK_BYTES = 180

/** The most connecting and sending may take before we hang up and offer browser print instead. */
export const SEND_TIMEOUT_MS = 25_000

export function bluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator && !!navigator.bluetooth
}

function choose(): Promise<BluetoothDevice> {
  return navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: PRINTER_SERVICES })
}

/** Opens the browser's device chooser (call it from a tap). Rejects with a NotFoundError when the chooser is closed. */
export async function pairPrinter(): Promise<{ id: string; name: string }> {
  const device = await choose()
  return { id: device.id, name: device.name?.trim() || device.id }
}

/** The saved printer when the browser already knows it (for background station printing with no user tap). */
export async function findSavedPrinter(deviceId: string | null): Promise<BluetoothDevice | null> {
  if (!deviceId || !bluetoothSupported()) return null
  const bluetooth = navigator.bluetooth
  if (typeof bluetooth.getDevices !== 'function') return null
  const devices = await bluetooth.getDevices()
  return devices.find((candidate) => candidate.id === deviceId) ?? null
}

/**
 * The saved printer if the browser can hand it back without asking; otherwise the chooser. Call it first thing in the
 * tap's handler, before any other await (loading the receipt): the chooser needs the tap's user activation.
 */
export async function findPrinter(deviceId: string | null): Promise<BluetoothDevice> {
  const saved = await findSavedPrinter(deviceId)
  if (saved) return saved
  return choose()
}

async function writableCharacteristic(server: BluetoothRemoteGATTServer): Promise<BluetoothRemoteGATTCharacteristic> {
  const services = await server.getPrimaryServices()
  for (const service of services) {
    let characteristics: BluetoothRemoteGATTCharacteristic[]
    try {
      characteristics = await service.getCharacteristics()
    } catch {
      continue
    }
    const writable = characteristics.find((c) => c.properties.write || c.properties.writeWithoutResponse)
    if (writable) return writable
  }
  throw new Error('No writable characteristic on this printer')
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Sends ESC/POS bytes to a printer from findPrinter: connect, find the first writable characteristic, write in
 * 180-byte chunks, disconnect. A write with response waits for the printer each time (no overflow); a printer that only
 * takes writes without response gets a short pause between chunks so its buffer keeps up. All of it must finish within
 * SEND_TIMEOUT_MS: a printer that stops answering is hung up on and the promise rejects with a TimeoutError.
 */
export async function sendToPrinter(device: BluetoothDevice, bytes: Uint8Array, timeoutMs = SEND_TIMEOUT_MS): Promise<void> {
  const gatt = device.gatt
  if (!gatt) throw new Error('This device has no GATT server')
  // disconnect() also cancels a connect still in progress.
  await withTimeout(send(gatt, bytes), timeoutMs, () => gatt.disconnect())
}

/** Finds the printer, then sends (for bytes already in hand, so the chooser still runs straight from the tap). */
export async function printBytes(bytes: Uint8Array, deviceId: string | null): Promise<void> {
  await sendToPrinter(await findPrinter(deviceId), bytes)
}

async function send(gatt: BluetoothRemoteGATTServer, bytes: Uint8Array): Promise<void> {
  const server = await gatt.connect()
  try {
    const characteristic = await writableCharacteristic(server)
    const withResponse = characteristic.properties.write
    for (let at = 0; at < bytes.length; at += CHUNK_BYTES) {
      // slice: a fresh ArrayBuffer-backed copy, as BufferSource requires
      const chunk = bytes.slice(at, at + CHUNK_BYTES)
      if (withResponse) {
        await characteristic.writeValueWithResponse(chunk)
      } else {
        await characteristic.writeValueWithoutResponse(chunk)
        await pause(15)
      }
    }
    // Let the last chunks leave the radio before hanging up.
    if (!withResponse) await pause(300)
  } finally {
    if (server.connected) server.disconnect()
  }
}
