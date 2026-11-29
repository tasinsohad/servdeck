import { staffText } from '@/lib/i18n/staff'
import { requireStaff } from '@/lib/auth/staff'
import { InfoIcon } from '@/components/icons'

/** Servdeck's message to every restaurant's staff (admin Settings), e.g. planned maintenance. */
export async function AnnouncementBanner({ text }: { text: string | null }) {
  if (!text) return null
  const t = staffText((await requireStaff()).lang)
  return (
    <div
      role="note"
      aria-label={t.common.announcementLabel}
      className="mb-6 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 print:hidden"
    >
      <InfoIcon className="mt-0.5 h-4 w-4 shrink-0" />
      <p>{text}</p>
    </div>
  )
}
