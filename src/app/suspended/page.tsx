import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { AuthShell } from '@/components/auth-shell'
import { AuthLanguageSwitch } from '@/components/auth-language-switch'
import { StaffTextProvider } from '@/components/staff-text'
import { getCurrentStaff } from '@/lib/auth/staff'
import { staffText } from '@/lib/i18n/staff'
import { getAuthPageLang } from '@/lib/i18n/staff-server'
import { signOut } from '@/app/app/actions'

/** A signed-in staff member sees their own language; otherwise the cookie / Accept-Language. */
async function pageLang() {
  const staff = await getCurrentStaff()
  return staff?.lang ?? (await getAuthPageLang())
}

export async function generateMetadata(): Promise<Metadata> {
  const t = staffText(await pageLang())
  return { title: t.auth.restaurantUnavailable, robots: { index: false, follow: false } }
}

/** Where requireStaff() sends staff of a suspended or closed restaurant. Never shows the admin's reason. */
export default async function SuspendedPage() {
  const staff = await getCurrentStaff()
  if (!staff) redirect('/login')
  if (staff.restaurantStatus === 'active') redirect('/app')
  const closed = staff.restaurantStatus === 'closed'
  const lang = staff.lang
  const t = staffText(lang)
  return (
    <StaffTextProvider lang={lang}>
      <AuthShell title={closed ? t.auth.closedTitle : t.auth.suspendedTitle} subtitle={staff.restaurantName}>
        <AuthLanguageSwitch lang={lang} />
        <p className="text-sm text-neutral-600">
          {closed ? t.auth.closedBody : t.auth.suspendedBody} {t.auth.contactSupport}
        </p>
        <form action={signOut} className="mt-6">
          <button className="btn-secondary w-full">{t.auth.logOut}</button>
        </form>
      </AuthShell>
    </StaffTextProvider>
  )
}
