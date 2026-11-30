'use client'

import Link from 'next/link'
import { PrinterIcon } from '@/components/icons'
import { useT } from '@/components/staff-text'
import type { Ticket } from '@/lib/orders/status'
import { useTicketPrinter } from './use-ticket-printer'

/**
 * Kitchen ticket station bar: toggle auto-printing of each new order on this device (once across all stations),
 * display the configured printer mode, and allow retrying failed auto-prints.
 */
export function TicketStation({ tickets }: { tickets: Ticket[] }) {
  const t = useT()
  const { station, printer, supported, toggle, failed, retryFailed, dismissFailed, portal } = useTicketPrinter(tickets)
  const btPaired = supported && !!printer.deviceId

  return (
    <div className="border-b border-[#1F2937] bg-[#0F172A] px-4 py-3 sm:px-6">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          role="switch"
          aria-checked={station.enabled}
          onClick={toggle}
          className={`inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm font-semibold transition-colors ${
            station.enabled
              ? 'border-emerald-600 bg-emerald-950/70 text-emerald-200'
              : 'border-[#1F2937] bg-[#111827] text-slate-300 hover:bg-slate-800'
          }`}
        >
          <PrinterIcon className="h-4 w-4" />
          {t.tickets.stationToggle}
        </button>
        <p className="text-xs text-slate-400">
          {btPaired
            ? t.tickets.bluetoothPrinter(printer.deviceName ?? t.tickets.bluetoothNone)
            : t.tickets.browserPrint}{' '}
          ·{' '}
          <Link href="/app/printer" className="text-slate-200 underline hover:text-white">
            {t.tickets.printWith}
          </Link>
        </p>
        {station.enabled && (
          <span className="chip border border-emerald-700 bg-emerald-950/60 text-xs text-emerald-300">
            {t.tickets.stationOn}
          </span>
        )}
      </div>
      {station.enabled && (
        <p className="mt-1.5 text-xs text-slate-400">
          {t.tickets.stationHint} {!btPaired && t.tickets.browserPrintHint}
        </p>
      )}
      {failed.length > 0 && (
        <ul className="mt-2 space-y-2">
          {failed.map((item) => (
            <li
              key={item.orderId}
              role="alert"
              className="flex flex-wrap items-center gap-2 rounded-lg border border-red-800 bg-red-950/70 px-3 py-2 text-sm text-red-200"
            >
              <span className="font-semibold">{t.tickets.couldNotPrint(item.orderNo)}</span>
              <button
                type="button"
                onClick={() => void retryFailed(item.orderId)}
                className="rounded border border-slate-500 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-700"
              >
                {t.tickets.printAgain}
              </button>
              <button
                type="button"
                onClick={() => dismissFailed(item.orderId)}
                className="ml-auto text-xs text-red-300 underline hover:text-white"
              >
                {t.tickets.dismiss}
              </button>
            </li>
          ))}
        </ul>
      )}
      {portal}
    </div>
  )
}
