'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PrinterIcon } from '@/components/icons'
import { useMessage, useT } from '@/components/staff-text'
import { GENERIC_ERROR } from '@/lib/actions'
import type { PaperWidth, ReceiptDoc } from '@/lib/print/receipt'
import { loadPrinterSettings } from '@/lib/print/printer-settings'
import { loadReceipt } from './actions'
import { ReceiptPaper, pageHeightMm, pageRule } from './receipt-paper'

/** On paper, only the receipt: never the page behind it or an open dialog (a modal dialog sits above the page). */
const ONLY_THE_RECEIPT = '@media print { body > :not(#receipt-print), dialog { display: none !important } }'

type Job = { doc: ReceiptDoc; width: PaperWidth }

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
  const [job, setJob] = useState<Job | null>(null)
  const paperRef = useRef<HTMLElement>(null)
  const pageRef = useRef<HTMLStyleElement>(null)

  // The print dialog has closed (or, on phones, has taken its snapshot): the page prints normally again.
  useEffect(() => {
    const done = () => setJob(null)
    window.addEventListener('afterprint', done)
    return () => window.removeEventListener('afterprint', done)
  }, [])

  useEffect(() => {
    const paper = paperRef.current
    const page = pageRef.current
    if (!job || !paper || !page) return
    let cancelled = false
    // The logo first: an image still loading is missing from the printout.
    const images = Array.from(paper.querySelectorAll('img')).map((img) =>
      img.complete ? undefined : img.decode().catch(() => undefined),
    )
    void Promise.all(images).then(() => {
      // Cancelled when React StrictMode runs the effect twice, so one tap prints once.
      if (cancelled) return
      page.textContent = `${ONLY_THE_RECEIPT} ${pageRule(job.width, pageHeightMm(paper))}`
      window.print()
    })
    return () => {
      cancelled = true
    }
  }, [job])

  async function print() {
    setLoading(true)
    setError(null)
    try {
      const result = await loadReceipt(sessionId)
      // The paper width saved on this device (Printer on this device), read at the tap.
      if (result.ok) setJob({ doc: result.doc, width: loadPrinterSettings().paper })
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
      {job &&
        createPortal(
          // Off-screen on screen; the only thing on paper (its style hides the rest of the page while it prints).
          <div id="receipt-print" aria-hidden className="fixed top-0 -left-[10000px] print:static">
            <style ref={pageRef} />
            <ReceiptPaper ref={paperRef} doc={job.doc} width={job.width} label="" />
          </div>,
          document.body,
        )}
    </>
  )
}
