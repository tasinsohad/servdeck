import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { Logo } from '@/components/logo'
import { LogOutIcon } from '@/components/icons'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { SessionKeeper } from '@/components/session-keeper'
import Link from 'next/link'
import { requireAdmin } from '@/lib/admin/auth'
import { adminRequires2fa } from '@/lib/admin/config'
import { ADMIN_ROLE_LABEL } from '@/lib/admin/permissions'
import { nextRenewal } from '@/lib/supabase/session-expiry'
import { adminLogOut } from '../(auth)/login/actions'
import { logOutEverywhere } from './actions'
import { AdminNav } from './admin-nav'
import { AdminBadge } from './chips'

export const metadata: Metadata = {
  title: { default: 'Servdeck admin', template: '%s · Servdeck admin' },
  robots: { index: false, follow: false },
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin()
  const role = ADMIN_ROLE_LABEL[admin.role]
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
      <aside className="border-b border-line bg-white lg:sticky lg:top-0 lg:row-span-2 lg:flex lg:h-screen lg:flex-col lg:border-b-0 lg:bg-ink">
        <div className="hidden items-center gap-2.5 px-6 pb-2 pt-5 lg:flex">
          <Logo tone="light" />
          <AdminBadge />
        </div>
        <p className="hidden px-6 pt-4 text-[11px] font-semibold uppercase tracking-wider text-neutral-400 lg:block">Platform</p>
        <AdminNav />
        <div className="mt-auto hidden border-t border-white/10 p-4 lg:block">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-400">Signed in as</p>
          <p className="mt-1 truncate text-sm font-semibold text-white">{admin.email}</p>
          <p className="text-xs text-neutral-400">{role}</p>
        </div>
      </aside>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-white px-4 py-3 lg:col-start-2 lg:row-start-1 lg:px-8">
        <span className="flex items-center gap-2 lg:hidden">
          <Logo size="sm" />
          <AdminBadge />
        </span>
        <span className="ml-auto flex min-w-0 items-center gap-2 text-sm text-neutral-600">
          <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink text-xs font-semibold text-white">
            {admin.email.slice(0, 1).toUpperCase()}
          </span>
          <span className="truncate">
            {admin.email} · {role}
          </span>
        </span>
        {!adminRequires2fa() && admin.aal !== 'aal2' && (
          <Link href="/admin/enroll" className="btn-secondary">
            Set up two-step login
          </Link>
        )}
        <form action={logOutEverywhere}>
          <ConfirmSubmit message="Sign this admin account out on every device?" className="btn-secondary">
            Log out everywhere
          </ConfirmSubmit>
        </form>
        <form action={adminLogOut}>
          <button className="btn-secondary">
            <LogOutIcon />
            Log out
          </button>
        </form>
      </header>
      <main className="px-4 py-6 lg:col-start-2 lg:row-start-2 lg:px-8 lg:py-8">
        <SessionKeeper renewIn={nextRenewal((await cookies()).getAll())} />
        {children}
      </main>
    </div>
  )
}
