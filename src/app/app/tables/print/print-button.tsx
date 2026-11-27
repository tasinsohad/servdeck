'use client'

import { PrinterIcon } from '@/components/icons'

export function PrintButton() {
  return (
    <button type="button" className="btn" onClick={() => window.print()}>
      <PrinterIcon />
      Print / Save as PDF
    </button>
  )
}
