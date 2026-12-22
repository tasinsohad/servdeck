import { AlertIcon } from '@/components/icons'
import { formatDhaka } from '@/lib/admin/format'
import type { AdminAccess } from '@/lib/auth/staff'

/**
 * On every staff screen while a Servdeck admin is inside this restaurant's account, and always in view while
 * scrolling. English like the rest of the admin panel: only admins ever see it.
 */
export function AdminAccessBanner({
  restaurantName,
  access,
  leave,
}: {
  restaurantName: string
  access: AdminAccess
  leave: () => Promise<void>
}) {
  return (
    <aside
      aria-label="Admin access"
      className="sticky top-2 z-30 mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 shadow-sm print:hidden"
    >
      <AlertIcon className="h-4 w-4 shrink-0" />
      <p className="min-w-0 flex-1 basis-40">
        <strong className="font-semibold">You&apos;re inside {restaurantName}&apos;s account.</strong>
        <span className="max-sm:hidden">
          {' '}
          Changes are live and logged as {access.adminEmail}. Access ends {formatDhaka(access.expiresAt)}.
        </span>
      </p>
      <form action={leave}>
        <button className="btn-secondary">Back to admin</button>
      </form>
    </aside>
  )
}
