'use client'

import { useState } from 'react'
import { useT } from '@/components/staff-text'
import { GENERIC_ERROR } from '@/lib/actions'
import type { FormState } from '@/lib/forms'
import { menuItemClass } from '@/components/overflow-menu'
import { downloadPng, downloadSvg } from '@/lib/qr/download'
import { loadCardFile, type CardFile } from './card-actions'

type Kind = 'png' | 'svg'

/** Two items for a row's ⋯ menu: the card as a print-quality PNG, or as SVG. Errors go to the row (`onResult`). */
export function CardDownload({
  tableId,
  label,
  onResult,
  load = () => loadCardFile(tableId ?? ''),
}: {
  tableId?: string
  label: string
  onResult: (state: FormState) => void
  load?: () => Promise<CardFile>
}) {
  const t = useT()
  const q = t.tables.qr
  const [busy, setBusy] = useState<Kind | null>(null)

  async function download(kind: Kind) {
    setBusy(kind)
    onResult({})
    try {
      const file = await load()
      if (!file.ok) return onResult({ error: file.error })
      if (kind === 'svg') downloadSvg(file.svg, file.fileName)
      else await downloadPng(file.svg, file.widthMm, file.heightMm, file.fileName)
    } catch {
      onResult({ error: GENERIC_ERROR })
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <button type="button" className={menuItemClass} disabled={busy !== null} aria-label={q.downloadAria('PNG', label)} onClick={() => download('png')}>
        {busy === 'png' ? q.preparing : q.downloadPng}
      </button>
      <button type="button" className={menuItemClass} disabled={busy !== null} aria-label={q.downloadAria('SVG', label)} onClick={() => download('svg')}>
        {busy === 'svg' ? q.preparing : q.downloadSvg}
      </button>
    </>
  )
}
