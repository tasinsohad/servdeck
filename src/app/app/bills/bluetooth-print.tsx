'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { CheckIcon, PrinterIcon } from '@/components/icons'
import { useT } from '@/components/staff-text'
import { findPrinter, sendToPrinter } from '@/lib/print/bluetooth'
import { receiptBytes } from '@/lib/print/draw'
import { trackUsageEvent } from '@/lib/activity/tracker'
import { PAPER, type ReceiptDoc } from '@/lib/print/receipt'
import { useBluetoothSupported, usePrinterSettings } from '@/lib/print/use-printer'

/** How long "Sent to printer" stays (the button stays off meanwhile, so one tap prints one receipt). */
const SENT_MS = 4000

/**
 * Print via Bluetooth, to the printer saved on this device (Printer on this device). Shown only where Web Bluetooth
 * works and a printer is saved. Any failure (the receipt, the radio, the printer, a printer that stops answering)
 * offers browser print instead.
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
  const [state, setState] = useState<'idle' | 'printing' | 'sent' | 'failed'>('idle')
  useEffect(() => {
    if (state !== 'sent') return
    const timer = setTimeout(() => setState('idle'), SENT_MS)
    return () => clearTimeout(timer)
  }, [state])
  if (!supported || !printer.deviceId) return null

  async function print() {
    setState('printing')
    try {
      // The printer first, straight from the tap: if the browser has to ask, its chooser needs the tap's activation,
      // which loading the receipt could outlast.
      const device = await findPrinter(printer.deviceId)
      const doc = await loadDoc()
      if (!doc) throw new Error('receipt not loaded')
      await sendToPrinter(device, receiptBytes(doc, PAPER[printer.paper].dots))
      trackUsageEvent({ kind: 'print', name: 'bill', props: { ok: true, mode: 'bluetooth' } })
      setState('sent')
    } catch (error) {
      console.error('bluetooth print failed', error)
      trackUsageEvent({ kind: 'print', name: 'bill', props: { ok: false, mode: 'bluetooth' } })
      setState('failed')
    }
  }

  return (
    <>
      <button type="button" className={className} disabled={state === 'printing' || state === 'sent'} onClick={print}>
        {state === 'sent' ? <CheckIcon /> : <PrinterIcon />}
        {state === 'printing' ? t.bill.printingBluetooth : t.bill.printBluetooth}
      </button>
      <span role="status" className="text-sm font-semibold text-brand-strong empty:hidden">
        {state === 'sent' ? t.bill.sentToPrinter : ''}
      </span>
      {state === 'failed' && (
        <div role="alert" className="flex w-full basis-full flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-3">
          <p className="text-sm font-medium text-red-700">{t.bill.printerUnreachable}</p>
          {fallback}
        </div>
      )}
    </>
  )
}
