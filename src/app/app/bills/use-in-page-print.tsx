'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { PaperWidth, ReceiptDoc } from '@/lib/print/receipt'
import { trackUsageEvent } from '@/lib/activity/tracker'
import { ReceiptPaper, pageHeightMm, pageRule } from './receipt-paper'

/** On paper, only the receipt: never the page behind it or an open dialog (a modal dialog sits above the page). */
const ONLY_THE_RECEIPT = '@media print { body > :not(#receipt-print), dialog { display: none !important } }'

type Job = { doc: ReceiptDoc; width: PaperWidth; label: string }

/**
 * Prints a receipt or kitchen ticket from the current page without opening a new tab.
 * Mounts `#receipt-print` off-screen, waits for images, sets `@page` height, and calls `window.print()`.
 */
export function useInPagePrint() {
  const [job, setJob] = useState<Job | null>(null)
  const paperRef = useRef<HTMLElement>(null)
  const pageRef = useRef<HTMLStyleElement>(null)
  const doneRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    const done = () => {
      if (job) {
        const isTicket = typeof window !== 'undefined' && window.location.pathname.includes('/kitchen')
        trackUsageEvent({
          kind: 'print',
          name: isTicket ? 'ticket' : 'bill',
          props: { ok: true, mode: 'browser' },
        })
      }
      setJob(null)
      doneRef.current?.()
      doneRef.current = null
    }
    window.addEventListener('afterprint', done)
    return () => window.removeEventListener('afterprint', done)
  }, [job])

  useEffect(() => {
    const paper = paperRef.current
    const page = pageRef.current
    if (!job || !paper || !page) return
    let cancelled = false
    // Images first: a lazily loaded logo would otherwise be missing from the printout.
    const images = Array.from(paper.querySelectorAll('img')).map((img) =>
      img.complete ? undefined : img.decode().catch(() => undefined),
    )
    void Promise.all(images).then(() => {
      if (cancelled) return
      page.textContent = `${ONLY_THE_RECEIPT} ${pageRule(job.width, pageHeightMm(paper))}`
      window.print()
    })
    return () => {
      cancelled = true
    }
  }, [job])

  const print = useCallback((doc: ReceiptDoc, width: PaperWidth, label = ''): Promise<void> => {
    return new Promise((resolve) => {
      doneRef.current?.()
      doneRef.current = resolve
      setJob({ doc, width, label })
    })
  }, [])

  const portal = job
    ? createPortal(
        <div id="receipt-print" aria-hidden className="fixed top-0 -left-[10000px] print:static">
          <style ref={pageRef} />
          <ReceiptPaper ref={paperRef} doc={job.doc} width={job.width} label={job.label} />
        </div>,
        document.body,
      )
    : null

  return { printing: job !== null, print, portal }
}
