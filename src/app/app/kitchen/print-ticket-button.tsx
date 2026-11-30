'use client'

import { useState } from 'react'
import { PrinterIcon } from '@/components/icons'
import { useStaffLang, useT } from '@/components/staff-text'
import { formatOrderNo, type Ticket } from '@/lib/orders/status'
import { findPrinter, sendToPrinter } from '@/lib/print/bluetooth'
import { receiptBytes } from '@/lib/print/draw'
import { PAPER } from '@/lib/print/receipt'
import { kitchenTicket } from '@/lib/print/ticket'
import { useBluetoothSupported, usePrinterSettings } from '@/lib/print/use-printer'
import { useInPagePrint } from '../bills/use-in-page-print'

/** Manual reprint on any kitchen ticket card (does not claim: always prints). */
export function PrintTicketButton({ ticket }: { ticket: Ticket }) {
  const t = useT()
  const lang = useStaffLang()
  const supported = useBluetoothSupported()
  const printer = usePrinterSettings()
  const { print: inPagePrint, portal } = useInPagePrint()
  const [busy, setBusy] = useState(false)
  const [btFailed, setBtFailed] = useState(false)

  const orderNo = formatOrderNo(ticket.orderNo)

  async function onPrint() {
    const doc = kitchenTicket(ticket, lang)
    if (!supported || !printer.deviceId) {
      setBtFailed(false)
      void inPagePrint(doc, printer.paper)
      return
    }
    setBusy(true)
    setBtFailed(false)
    try {
      const device = await findPrinter(printer.deviceId)
      await sendToPrinter(device, receiptBytes(doc, PAPER[printer.paper].dots))
    } catch (error) {
      console.error('reprint ticket failed', error)
      setBtFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={onPrint}
        disabled={busy}
        aria-label={t.tickets.printTicketFor(orderNo)}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 text-sm font-semibold text-slate-100 transition-colors hover:bg-slate-700 disabled:opacity-50"
      >
        <PrinterIcon className="h-4 w-4" />
        {busy ? t.tickets.printing : t.tickets.printTicket}
      </button>
      {btFailed && (
        <div role="alert" className="flex w-full basis-full flex-wrap items-center gap-2 rounded-lg border border-red-800 bg-red-950/60 p-2.5 text-xs text-red-200">
          <span>{t.tickets.couldNotPrint(orderNo)}</span>
          <button
            type="button"
            onClick={() => {
              setBtFailed(false)
              void inPagePrint(kitchenTicket(ticket, lang), printer.paper)
            }}
            className="rounded border border-slate-600 bg-slate-800 px-2.5 py-1 font-semibold text-slate-100 hover:bg-slate-700"
          >
            {t.tickets.browserPrint}
          </button>
        </div>
      )}
      {portal}
    </>
  )
}
