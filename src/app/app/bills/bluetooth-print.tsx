'use client'

import { useState, type ReactNode } from 'react'
import { PrinterIcon } from '@/components/icons'
import { useT } from '@/components/staff-text'
import { printBytes } from '@/lib/print/bluetooth'
import { receiptBytes } from '@/lib/print/draw'
import { PAPER, type ReceiptDoc } from '@/lib/print/receipt'
import { useBluetoothSupported, usePrinterSettings } from '@/lib/print/use-printer'

/**
 * Print via Bluetooth, to the printer saved on this device (Printer on this device). Shown only where Web Bluetooth
 * works and a printer is saved. Any failure (the receipt, the radio, the printer) offers browser print instead.
 */
export function BluetoothPrintButton({
  loadDoc,
  fallback,
  className = 'btn-action min-h-11',
}: {
  loadDoc: () => Promise<ReceiptDoc | null>
  /** The browser-print control shown after a failure. */
  fallback: ReactNode
  className?: string
}) {
  const t = useT()
  const supported = useBluetoothSupported()
  const printer = usePrinterSettings()
  const [state, setState] = useState<'idle' | 'printing' | 'failed'>('idle')
  if (!supported || !printer.deviceId) return null

  async function print() {
    setState('printing')
    try {
      const doc = await loadDoc()
      if (!doc) throw new Error('receipt not loaded')
      await printBytes(receiptBytes(doc, PAPER[printer.paper].dots), printer.deviceId)
      setState('idle')
    } catch (error) {
      console.error('bluetooth print failed', error)
      setState('failed')
    }
  }

  return (
    <>
      <button type="button" className={className} disabled={state === 'printing'} onClick={print}>
        <PrinterIcon />
        {state === 'printing' ? t.bill.printingBluetooth : t.bill.printBluetooth}
      </button>
      {state === 'failed' && (
        <div role="alert" className="flex w-full basis-full flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-3">
          <p className="text-sm font-medium text-red-700">{t.bill.printerUnreachable}</p>
          {fallback}
        </div>
      )}
    </>
  )
}
