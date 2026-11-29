'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { PrinterIcon } from '@/components/icons'
import { useT } from '@/components/staff-text'
import { PAPER, type PaperWidth, type ReceiptDoc, type ReceiptLine } from '@/lib/print/receipt'
import { BluetoothPrintButton } from '../../bluetooth-print'

const WIDTHS = Object.keys(PAPER).map(Number) as PaperWidth[]

/** The receipt at the chosen paper width. Only the receipt prints: the controls are hidden on paper. */
export function ReceiptView({
  doc,
  tableLabel,
  restaurantName,
  initialWidth,
  autoPrint,
}: {
  doc: ReceiptDoc
  tableLabel: string
  restaurantName: string
  initialWidth: PaperWidth
  autoPrint: boolean
}) {
  const t = useT()
  const [width, setWidth] = useState<PaperWidth>(initialWidth)
  const paper = useRef<HTMLElement>(null)
  // `auto` is not a valid page height (browsers fall back to A4/Letter), so the page is as tall as the receipt.
  const [height, setHeight] = useState(200)
  useLayoutEffect(() => {
    const element = paper.current
    if (element) setHeight(Math.ceil(element.offsetHeight / (96 / 25.4)) + 2)
  }, [width, doc])

  useEffect(() => {
    if (!autoPrint) return
    // A moment for the logo to arrive before the print dialog takes a snapshot. The cleanup cancels the first run
    // under React StrictMode, so the second one prints once.
    const timer = setTimeout(() => window.print(), 400)
    return () => clearTimeout(timer)
  }, [autoPrint])

  return (
    <div className="space-y-4">
      {/* The paper size of the printout: the roll's width, as tall as the receipt. */}
      <style>{`@page { size: ${width}mm ${height}mm; margin: 0 }`}</style>
      <div className="space-y-3 print:hidden">
        <h1 className="text-xl font-semibold text-ink">{t.bill.receiptTitle(tableLabel)}</h1>
        <p className="text-sm text-muted">{t.bill.receiptHint}</p>
        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label={t.bill.receiptPaper} className="flex gap-2">
            {WIDTHS.map((mm) => (
              <button
                key={mm}
                type="button"
                aria-pressed={width === mm}
                onClick={() => setWidth(mm)}
                className={`min-h-11 rounded-lg border px-4 text-sm font-semibold ${
                  width === mm ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink'
                }`}
              >
                {t.bill.receiptPaperOption(mm)}
              </button>
            ))}
          </div>
          <button type="button" className="btn-action min-h-11" onClick={() => window.print()}>
            <PrinterIcon />
            {t.bill.receiptPrint}
          </button>
          <BluetoothPrintButton
            loadDoc={async () => doc}
            className="btn-secondary min-h-11"
            fallback={
              <button type="button" className="btn-secondary min-h-10" onClick={() => window.print()}>
                {t.bill.printInBrowser}
              </button>
            }
          />
          <Link href="/app/live" className="btn-secondary min-h-11">
            {t.bill.receiptBack}
          </Link>
        </div>
        <Link href="/app/printer" className="inline-block text-sm font-medium text-brand-strong underline">
          {t.bill.printerLink}
        </Link>
      </div>
      <article
        ref={paper}
        data-testid="receipt"
        aria-label={restaurantName}
        style={{ width: `${width}mm` }}
        className="mx-auto max-w-full bg-white px-[3mm] py-[4mm] text-[12px] leading-snug text-black print:mx-0 print:max-w-none print:px-[2mm] print:py-[2mm]"
      >
        {doc.logoUrl && (
          // eager: lazily loaded images can be missing from the printout
          <Image
            src={doc.logoUrl}
            alt=""
            width={96}
            height={96}
            loading="eager"
            className="mx-auto mb-2 h-16 w-16 object-contain grayscale"
          />
        )}
        {doc.lines.map((line, index) => (
          <Line key={index} line={line} />
        ))}
      </article>
    </div>
  )
}

function Line({ line }: { line: ReceiptLine }) {
  switch (line.kind) {
    case 'divider':
      return <hr className="my-1.5 border-0 border-t border-dashed border-black" />
    case 'gap':
      return <div className="h-6" aria-hidden />
    case 'row':
      return (
        <div className={`flex items-baseline justify-between gap-2 tabular-nums ${line.bold ? 'font-bold' : ''}`}>
          <span className="min-w-0 break-words">{line.left}</span>
          <span className="shrink-0">{line.right}</span>
        </div>
      )
    case 'text':
      return (
        <p
          className={`whitespace-pre-wrap break-words ${
            line.align === 'center' ? 'text-center' : line.align === 'right' ? 'text-right' : ''
          } ${line.bold ? 'font-bold' : ''} ${line.size === 'large' ? 'text-base' : ''}`}
        >
          {line.text}
        </p>
      )
  }
}
