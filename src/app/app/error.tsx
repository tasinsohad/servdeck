'use client'

import { useT } from '@/components/staff-text'

export default function StaffError({ retry }: { error: unknown; retry: () => void }) {
  const t = useT()
  return (
    <div role="alert" className="space-y-3">
      <p className="font-semibold">{t.common.somethingWentWrong}</p>
      <p>{t.common.errorPageText}</p>
      <button type="button" onClick={() => retry()} className="btn">{t.common.tryAgain}</button>
    </div>
  )
}
