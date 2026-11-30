'use client'

import { useState, type ReactNode } from 'react'
import { PrinterIcon } from '@/components/icons'
import { useMessage, useT } from '@/components/staff-text'
import { GENERIC_ERROR } from '@/lib/actions'
import { loadPrinterSettings } from '@/lib/print/printer-settings'
import { loadReceipt } from './actions'
import { useInPagePrint } from './use-in-page-print'

/**
 * Prints a table's bill from the page the staff member is on: no new tab. The receipt is drawn off-screen in this
 * page and the browser's print dialog shows only it, at the paper width saved on this device (80 mm by default).
 */
export function PrintBillButton({
  sessionId,
  label,
  className = 'btn-secondary min-h-11',
}: {
  sessionId: string
  label: ReactNode
  className?: string
}) {
  const t = useT()
  const message = useMessage()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { print: inPagePrint, portal } = useInPagePrint()

  async function print() {
    setLoading(true)
    setError(null)
    try {
      const result = await loadReceipt(sessionId)
      // The paper width saved on this device (Printer on this device), read at the tap.
      if (result.ok) void inPagePrint(result.doc, loadPrinterSettings().paper)
      else setError(result.error)
    } catch {
      setError(GENERIC_ERROR)
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <button type="button" className={className} disabled={loading} onClick={print}>
        <PrinterIcon />
        {loading ? t.bill.preparingPrint : label}
      </button>
      {error && (
        <p role="alert" className="w-full basis-full text-sm font-medium text-red-700">
          {message(error)}
        </p>
      )}
      {portal}
    </>
  )
}
