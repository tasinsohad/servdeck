import Link from 'next/link'
import type { Lang } from '@/lib/i18n'
import { staffText } from '@/lib/i18n/staff'
import { RegenerateTakeawayQr } from './regenerate-takeaway-qr'

/** The restaurant's one takeaway (counter) QR: open it, print it with the table cards, or make a new code. */
export function TakeawayQrCard({ lang, code, url, svg }: { lang: Lang; code: string; url: string; svg: string }) {
  const t = staffText(lang).tables
  return (
    <section aria-label={t.takeawayQrTitle} className="card flex flex-wrap items-center gap-4 p-4 sm:p-5">
      <div role="img" aria-label={t.takeawayQrTitle} className="w-28 shrink-0" dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="min-w-0 flex-1 space-y-1">
        <h2 className="text-base font-semibold text-ink">{t.takeawayQrTitle}</h2>
        <p className="text-sm text-muted">{t.takeawayQrHint}</p>
        <p className="break-all text-xs text-neutral-500">{url}</p>
      </div>
      <div className="flex flex-wrap items-start gap-2">
        <Link href={`/p/${code}`} aria-label={t.openTakeaway} className="btn-secondary min-h-10">
          {t.open}
        </Link>
        <RegenerateTakeawayQr />
      </div>
    </section>
  )
}
