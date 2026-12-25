import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import Image from 'next/image'
import Link from 'next/link'
import { Logo } from '@/components/logo'
import { LogOutIcon, PrinterIcon } from '@/components/icons'
import { requireStaff } from '@/lib/auth/staff'
import { loadPublicSettings } from '@/lib/settings-server'
import { publicImageUrl } from '@/lib/images'
import { StaffTextProvider } from '@/components/staff-text'
import { AdminAccessBanner } from '@/components/admin-access-banner'
import { ActivityTracker } from '@/components/activity-tracker'
import { SessionKeeper } from '@/components/session-keeper'
import { loadActiveCalls } from '@/lib/help/load'
import { createClient } from '@/lib/supabase/server'
import { nextRenewal } from '@/lib/supabase/session-expiry'
import { staffText } from '@/lib/i18n/staff'
import { WaiterCallRinger } from './waiter-call-ringer'
import { AnnouncementBanner } from './announcement-banner'
import { SubscriptionBanner } from './subscription-banner'
import { signOut } from './actions'
import { ChangePasswordForm } from './change-password-form'
import { LanguageMenu } from './language-menu'
import { banglaEnabled } from '@/lib/languages'
import { GateRedirect } from './gate-redirect'
import { NativeAppSetup } from './native-app-setup'
import { OnShiftToggle } from './on-shift-toggle'
import { ProfileMenu } from './profile-menu'
import { StaffNav, type NavKey } from './staff-nav'

// "Add to Home Screen" on iPhone opens the staff app full screen with its own icon.
export const metadata: Metadata = {
  appleWebApp: { capable: true, title: 'Servdeck', statusBarStyle: 'default' },
  icons: { apple: '/icon-192.png' },
}

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const [staff, settings] = await Promise.all([
    requireStaff(undefined, { allowMustChangePassword: true }),
    loadPublicSettings(),
  ])
  const t = staffText(staff.lang)
  const keeper = <SessionKeeper renewIn={nextRenewal((await cookies()).getAll())} />
  if (staff.mustChangePassword) {
    return (
      <StaffTextProvider lang={staff.lang}>
      <main className="mx-auto max-w-sm px-4 py-12">
        <GateRedirect />
        {keeper}
        <div className="mb-8"><Logo /></div>
        <h1 className="page-title">{t.account.setPasswordTitle}</h1>
        <p className="mb-6 mt-1 text-neutral-600">
          {t.account.setPasswordIntro(staff.name)}
        </p>
        {banglaEnabled() && (
          <div className="mb-4"><LanguageMenu personal={staff.personalLang} restaurantDefault={staff.restaurantLang} /></div>
        )}
        <ChangePasswordForm />
        <form action={signOut} className="mt-4 text-center">
          <button className="text-sm underline">{t.nav.logOut}</button>
        </form>
      </main>
      </StaffTextProvider>
    )
  }
  const isManager = staff.role === 'manager'
  const cooks = staff.role === 'kitchen' || isManager
  const serves = staff.role === 'waiter' || isManager
  const initialCalls =
    staff.role === 'waiter' && staff.restaurantStatus === 'active'
      ? await loadActiveCalls(await createClient(), staff.restaurantId).catch(() => [])
      : []
  const navItems: NavKey[] = [
    'home',
    ...(cooks ? (['kitchen'] as const) : []),
    ...(serves ? (['live'] as const) : []),
    ...(isManager ? (['tables', 'menu', 'staff', 'settings'] as const) : []),
  ]
  return (
    <StaffTextProvider lang={staff.lang}>
    <div className="min-h-screen lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
      <aside className="print:hidden lg:sticky lg:border-b-0 lg:bg-ink lg:top-0 lg:row-span-2 lg:flex lg:h-screen lg:flex-col">
        <div className="hidden px-6 pb-2 pt-5 lg:block">
          <Logo tone="light" />
        </div>
        <StaffNav items={navItems} />
        <div className="mt-auto hidden border-t border-white/10 p-4 lg:block">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-400">{t.nav.restaurant}</p>
          <p className="mt-1 truncate text-sm font-semibold text-white">{staff.restaurantName}</p>
        </div>
      </aside>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-white px-4 py-3 print:hidden lg:col-start-2 lg:row-start-1 lg:px-8">
        <span className="lg:hidden">
          <Logo size="sm" />
        </span>
        <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-ink max-lg:hidden">
          {staff.restaurantLogoPath && (
            <Image
              src={publicImageUrl(staff.restaurantLogoPath)}
              alt={t.common.logoAlt(staff.restaurantName)}
              width={32}
              height={32}
              sizes="32px"
              priority
              className="h-8 w-8 rounded-md border border-line object-contain"
            />
          )}
          <span className="truncate">{staff.restaurantName}</span>
        </span>
        <ProfileMenu name={staff.name} role={staff.role} />
        {staff.role === 'waiter' && (
          <OnShiftToggle
            onShift={staff.onShift}
            shiftSource={staff.shiftSource}
            effectiveShiftStart={staff.effectiveShiftStart}
            effectiveShiftEnd={staff.effectiveShiftEnd}
          />
        )}
        <LanguageMenu personal={staff.personalLang} restaurantDefault={staff.restaurantLang} />
        <Link href="/app/printer" className="btn-secondary">
          <PrinterIcon />
          <span className="max-sm:sr-only">{t.bill.printerLink}</span>
        </Link>
        {!staff.adminAccess && (
          <form action={signOut}>
            <button className="btn-secondary">
              <LogOutIcon />
              {t.nav.logOut}
            </button>
          </form>
        )}
      </header>
      <main className="px-4 py-6 max-lg:pb-24 print:p-0 lg:col-start-2 lg:row-start-2 lg:px-8 lg:py-8">
        {keeper}
        {staff.adminAccess ? (
          <AdminAccessBanner restaurantName={staff.restaurantName} access={staff.adminAccess} leave={signOut} />
        ) : (
          <ActivityTracker restaurantId={staff.restaurantId} actor="staff" />
        )}
        <NativeAppSetup keepAwake={staff.role === 'kitchen'} />
        {staff.role === 'waiter' && (
          <WaiterCallRinger
            restaurantId={staff.restaurantId}
            initialCalls={initialCalls}
            onShift={staff.onShift}
            shiftSource={staff.shiftSource}
            effectiveShiftStart={staff.effectiveShiftStart}
            effectiveShiftEnd={staff.effectiveShiftEnd}
          />
        )}
        <AnnouncementBanner text={settings.banner} />
        <SubscriptionBanner
          lang={staff.lang}
          role={staff.role}
          endsOn={staff.subscriptionEndsOn}
          kind={staff.subscriptionKind}
        />
        {children}
      </main>
    </div>
    </StaffTextProvider>
  )
}
