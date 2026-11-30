'use client'

import Link from 'next/link'
import { useState } from 'react'
import { FormMessage } from '@/components/form-message'
import { useT } from '@/components/staff-text'
import type { FormState } from '@/lib/forms'
import type { Lang } from '@/lib/i18n'
import { CardDownload } from './card-download'
import { loadCounterCardFile } from './card-actions'
import { RegenerateTakeawayQr } from './regenerate-takeaway-qr'

/** The restaurant's one takeaway (counter) QR: open it, print it with the table cards, download it, or make a new code. */
export function TakeawayQrCard({ code, url, svg }: { lang?: Lang; code: string; url: string; svg: string }) {
  const t = useT().tables
  const [downloadState, setDownloadState] = useState<FormState>({})
  return (
    <section aria-label={t.takeawayQrTitle} className="card flex flex-wrap items-center gap-4 p-4 sm:p-5">
      <div role="img" aria-label={t.takeawayQrTitle} className="w-28 shrink-0" dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="min-w-0 flex-1 space-y-1">
        <h2 className="text-base font-semibold text-ink">{t.takeawayQrTitle}</h2>
        <p className="text-sm text-muted">{t.takeawayQrHint}</p>
        <p className="break-all text-xs text-neutral-500">{url}</p>
        <FormMessage state={downloadState} />
      </div>
      <div className="flex flex-wrap items-start gap-2">
        <Link href={`/p/${code}`} aria-label={t.openTakeaway} className="btn-secondary min-h-10">
          {t.open}
        </Link>
        <div className="flex flex-wrap gap-1 rounded-md border border-line bg-white p-1">
          <CardDownload label={t.qr.counterLabel} load={loadCounterCardFile} onResult={setDownloadState} />
        </div>
        <RegenerateTakeawayQr />
      </div>
    </section>
  )
}
