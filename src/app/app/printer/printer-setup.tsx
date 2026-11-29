'use client'

import { useState } from 'react'
import { PrinterIcon } from '@/components/icons'
import { useStaffLang, useT } from '@/components/staff-text'
import { pairPrinter, printBytes } from '@/lib/print/bluetooth'
import { receiptBytes } from '@/lib/print/draw'
import { savePrinterSettings } from '@/lib/print/printer-settings'
import { PAPER, testReceipt, type PaperWidth } from '@/lib/print/receipt'
import { useBluetoothSupported, usePrinterSettings } from '@/lib/print/use-printer'

const WIDTHS = Object.keys(PAPER).map(Number) as PaperWidth[]

type Notice = { tone: 'ok' | 'error'; text: string }

/** Pair, paper width, Test print and Forget, for the printer saved in this browser. Without Bluetooth, the paper width
 * alone: browser print uses it too. */
export function PrinterSetup({ restaurantName }: { restaurantName: string }) {
  const t = useT()
  const lang = useStaffLang()
  const supported = useBluetoothSupported()
  const printer = usePrinterSettings()
  const [busy, setBusy] = useState<'pair' | 'test' | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)

  if (!supported) {
    return (
      <section className="card p-4 sm:p-6">
        <div className="space-y-5">
          <p role="status" className="text-sm font-medium text-ink">
            {t.bill.printerUnsupported}
          </p>
          <PaperWidthChoice />
        </div>
      </section>
    )
  }

  async function pair() {
    setBusy('pair')
    setNotice(null)
    try {
      const device = await pairPrinter()
      savePrinterSettings({ ...printer, deviceId: device.id, deviceName: device.name })
    } catch (error) {
      // Closing the chooser without picking is not a failure.
      if (!(error instanceof DOMException && error.name === 'NotFoundError')) {
        console.error('pair printer failed', error)
        setNotice({ tone: 'error', text: t.bill.pairFailed })
      }
    } finally {
      setBusy(null)
    }
  }

  async function testPrint() {
    setBusy('test')
    setNotice(null)
    try {
      await printBytes(receiptBytes(testReceipt(restaurantName, lang, new Date()), PAPER[printer.paper].dots), printer.deviceId)
      setNotice({ tone: 'ok', text: t.bill.testPrintSent })
    } catch (error) {
      console.error('test print failed', error)
      setNotice({ tone: 'error', text: t.bill.printerUnreachable })
    } finally {
      setBusy(null)
    }
  }

  function forget() {
    savePrinterSettings({ ...printer, deviceId: null, deviceName: null })
    setNotice({ tone: 'ok', text: t.bill.printerForgotten })
  }

  return (
    <section className="card space-y-5 p-4 sm:p-6">
      <div className="space-y-1">
        <p className="text-base font-semibold text-ink" data-testid="printer-name">
          {printer.deviceId ? t.bill.printerPaired(printer.deviceName ?? printer.deviceId) : t.bill.printerNone}
        </p>
        <p className="text-sm text-muted">{t.bill.pairHint}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-action min-h-11" disabled={busy !== null} onClick={pair}>
          <PrinterIcon />
          {printer.deviceId ? t.bill.pairAnother : t.bill.pairPrinter}
        </button>
      </div>
      <PaperWidthChoice />
      {printer.deviceId && (
        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          <button type="button" className="btn-secondary min-h-11" disabled={busy !== null} onClick={testPrint}>
            {busy === 'test' ? t.bill.printingBluetooth : t.bill.testPrint}
          </button>
          <button type="button" className="btn-secondary min-h-11" disabled={busy !== null} onClick={forget}>
            {t.bill.forgetPrinter}
          </button>
        </div>
      )}
      {notice && (
        <p
          role={notice.tone === 'error' ? 'alert' : 'status'}
          className={`text-sm font-medium ${notice.tone === 'error' ? 'text-red-700' : 'text-brand-strong'}`}
        >
          {notice.text}
        </p>
      )}
    </section>
  )
}

/** The receipt paper on this device: Bluetooth printing and browser print (Print bill) both print at this width. */
function PaperWidthChoice() {
  const t = useT()
  const printer = usePrinterSettings()
  return (
    <div role="group" aria-label={t.bill.receiptPaper} className="space-y-2">
      <p className="text-sm font-medium text-neutral-700">{t.bill.receiptPaper}</p>
      <div className="flex gap-2">
        {WIDTHS.map((mm) => (
          <button
            key={mm}
            type="button"
            aria-pressed={printer.paper === mm}
            onClick={() => savePrinterSettings({ ...printer, paper: mm })}
            className={`min-h-11 rounded-lg border px-4 text-sm font-semibold ${
              printer.paper === mm ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink'
            }`}
          >
            {t.bill.receiptPaperOption(mm)}
          </button>
        ))}
      </div>
    </div>
  )
}
