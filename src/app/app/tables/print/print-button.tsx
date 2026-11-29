'use client'

import { PrinterIcon } from '@/components/icons'
import { useT } from '@/components/staff-text'

export function PrintButton() {
  const t = useT()
  return (
    <button type="button" className="btn-action" onClick={() => window.print()}>
      <PrinterIcon />
      {t.tables.printButton}
    </button>
  )
}
