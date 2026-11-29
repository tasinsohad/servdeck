'use client'

import { LoadingShell } from '@/components/skeleton'
import { useT } from '@/components/staff-text'

/** LoadingShell for staff screens: the screen-reader label is in the staff member's language. */
export function StaffLoadingShell({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  const t = useT()
  return (
    <LoadingShell className={className} label={t.common.loading}>
      {children}
    </LoadingShell>
  )
}
