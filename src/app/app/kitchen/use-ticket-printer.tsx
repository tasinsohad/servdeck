'use client'

import { useEffect, useRef, useState } from 'react'
import { useStaffLang } from '@/components/staff-text'
import { formatOrderNo, type Ticket } from '@/lib/orders/status'
import { findPrinter, findSavedPrinter, sendToPrinter } from '@/lib/print/bluetooth'
import { receiptBytes } from '@/lib/print/draw'
import { trackUsageEvent } from '@/lib/activity/tracker'
import { PAPER, type ReceiptDoc } from '@/lib/print/receipt'
import { ticketsToClaim } from '@/lib/print/station-queue'
import { saveStationSettings, useStationSettings } from '@/lib/print/station-settings'
import { kitchenTicket } from '@/lib/print/ticket'
import { useBluetoothSupported, usePrinterSettings } from '@/lib/print/use-printer'
import { useInPagePrint } from '../bills/use-in-page-print'
import { claimTicket } from './actions'

export type FailedTicket = { orderId: string; orderNo: string; doc: ReceiptDoc }

/**
 * Ticket-station runner for the kitchen board: when enabled on this device, automatically claims each unclaimed
 * New or Preparing order (oldest first, last 30 min) and prints its ticket once via paired Bluetooth printer or
 * browser print. Printer failures keep the claim and surface a "Couldn't print ticket #…" banner with retry.
 */
export function useTicketPrinter(tickets: Ticket[]) {
  const lang = useStaffLang()
  const station = useStationSettings()
  const printer = usePrinterSettings()
  const supported = useBluetoothSupported()
  const { print: inPagePrint, portal } = useInPagePrint()
  const [failed, setFailed] = useState<FailedTicket[]>([])
  const attemptedRef = useRef<Set<string>>(new Set())
  const runningRef = useRef(false)
  const latestRef = useRef({ tickets, lang, station, printer, supported })

  useEffect(() => {
    latestRef.current = { tickets, lang, station, printer, supported }
  })

  useEffect(() => {
    if (!station.enabled || !station.deviceId) return
    if (runningRef.current) return
    const queue = ticketsToClaim(tickets, Date.now()).filter((ticket) => !attemptedRef.current.has(ticket.id))
    if (queue.length === 0) return

    let cancelled = false
    runningRef.current = true

    const processQueue = async () => {
      try {
        for (const ticket of queue) {
          if (cancelled || !latestRef.current.station.enabled) break
          if (attemptedRef.current.has(ticket.id)) continue
          attemptedRef.current.add(ticket.id)

          const claimed = await claimTicket(ticket.id, latestRef.current.station.deviceId)
          if (!claimed.ok || !claimed.print) continue

          const current = latestRef.current
          const doc = kitchenTicket(ticket, current.lang)
          const useBt = current.supported && !!current.printer.deviceId
          try {
            if (useBt) {
              const device = await findSavedPrinter(current.printer.deviceId)
              if (!device) throw new Error('printer not paired or offline')
              await sendToPrinter(device, receiptBytes(doc, PAPER[current.printer.paper].dots))
              trackUsageEvent({ kind: 'print', name: 'ticket', props: { ok: true, mode: 'bluetooth' } })
            } else {
              await inPagePrint(doc, current.printer.paper)
            }
          } catch (error) {
            console.error('station ticket print failed', error)
            trackUsageEvent({
              kind: 'print',
              name: 'ticket',
              props: { ok: false, mode: useBt ? 'bluetooth' : 'browser' },
            })
            if (!cancelled) {
              setFailed((prev) => [
                ...prev.filter((item) => item.orderId !== ticket.id),
                { orderId: ticket.id, orderNo: formatOrderNo(ticket.orderNo), doc },
              ])
            }
          }
        }
      } finally {
        runningRef.current = false
      }
    }

    void processQueue()
    return () => {
      cancelled = true
    }
  }, [tickets, station.enabled, station.deviceId, inPagePrint])

  function toggle() {
    saveStationSettings({ enabled: !station.enabled, deviceId: station.deviceId || undefined })
  }

  async function retryFailed(orderId: string) {
    const item = failed.find((entry) => entry.orderId === orderId)
    if (!item) return
    const useBt = supported && !!printer.deviceId
    try {
      if (useBt) {
        const device = await findPrinter(printer.deviceId)
        await sendToPrinter(device, receiptBytes(item.doc, PAPER[printer.paper].dots))
      } else {
        await inPagePrint(item.doc, printer.paper)
      }
      setFailed((prev) => prev.filter((entry) => entry.orderId !== orderId))
    } catch (error) {
      console.error('retry ticket print failed', error)
    }
  }

  function dismissFailed(orderId: string) {
    setFailed((prev) => prev.filter((entry) => entry.orderId !== orderId))
  }

  return {
    station,
    printer,
    supported,
    toggle,
    failed,
    retryFailed,
    dismissFailed,
    portal,
  }
}
