import Image from 'next/image'
import type { Ref } from 'react'
import type { PaperWidth, ReceiptDoc, ReceiptLine } from '@/lib/print/receipt'

/** CSS pixels per millimetre (96 px to the inch). */
const PX_PER_MM = 96 / 25.4

/** The page height for a receipt: as tall as the paper (`auto` is not a valid page height; browsers fall back to A4). */
export function pageHeightMm(paper: HTMLElement): number {
  return Math.ceil(paper.offsetHeight / PX_PER_MM) + 2
}

/** The `@page` rule for a receipt: the roll's width, as tall as the receipt, no margins. */
export function pageRule(width: PaperWidth, heightMm: number): string {
  return `@page { size: ${width}mm ${heightMm}mm; margin: 0 }`
}

/** The receipt itself, as it prints: the print page and the in-page Print bill button both draw it. */
export function ReceiptPaper({
  doc,
  width,
  label,
  ref,
  className = '',
}: {
  doc: ReceiptDoc
  width: PaperWidth
  label: string
  ref?: Ref<HTMLElement>
  className?: string
}) {
  return (
    <article
      ref={ref}
      data-testid="receipt"
      aria-label={label}
      style={{ width: `${width}mm` }}
      className={`bg-white px-[3mm] py-[4mm] text-[12px] leading-snug text-black print:mx-0 print:max-w-none print:px-[2mm] print:py-[2mm] ${className}`}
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
