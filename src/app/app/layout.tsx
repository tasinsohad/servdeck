import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { requireStaff } from '@/lib/auth/staff'
import { publicImageUrl } from '@/lib/images'
import { signOut } from './actions'
import { ChangePasswordForm } from './change-password-form'
import { GateRedirect } from './gate-redirect'
import { OnShiftToggle } from './on-shift-toggle'

// "Add to Home Screen" on iPhone opens the staff app full screen with its own icon.
export const metadata: Metadata = {
  appleWebApp: { capable: true, title: 'Servdeck', statusBarStyle: 'default' },
  icons: { apple: '/icon-192.png' },
}

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaff(undefined, { allowMustChangePassword: true })
  if (staff.mustChangePassword) {
    return (
      <main className="mx-auto max-w-sm p-6">
        <GateRedirect />
        <h1 className="text-2xl font-semibold">Set your password</h1>
        <p className="mb-6 mt-1 text-neutral-600">
          Hi {staff.name}, choose your own password to replace the temporary one from your manager.
        </p>
        <ChangePasswordForm />
        <form action={signOut} className="mt-4 text-center">
          <button className="text-sm underline">Log out</button>
        </form>
      </main>
    )
  }
  const isManager = staff.role === 'manager'
  const cooks = staff.role === 'kitchen' || isManager
  const serves = staff.role === 'waiter' || isManager
  return (
    <div className="min-h-screen">
      <header className="flex flex-wrap items-center gap-4 border-b px-4 py-3 print:hidden">
        <span className="flex items-center gap-2 font-semibold">
          {staff.restaurantLogoPath && (
            <Image
              src={publicImageUrl(staff.restaurantLogoPath)}
              alt={`${staff.restaurantName} logo`}
              width={32}
              height={32}
              className="h-8 w-8 rounded object-contain"
            />
          )}
          {staff.restaurantName}
        </span>
        <nav className="flex gap-3 text-sm">
          <Link href="/app">Home</Link>
          {cooks && <Link href="/app/kitchen">Kitchen</Link>}
          {serves && <Link href="/app/live">Live tables</Link>}
          {isManager && (
            <>
              <Link href="/app/tables">Tables</Link>
              <Link href="/app/menu">Menu</Link>
              <Link href="/app/staff">Staff</Link>
              <Link href="/app/settings">Settings</Link>
            </>
          )}
        </nav>
        <span className="ml-auto text-sm text-neutral-600">{staff.name} · {staff.role}</span>
        {staff.role === 'waiter' && <OnShiftToggle onShift={staff.onShift} />}
        <form action={signOut}>
          <button className="text-sm underline">Log out</button>
        </form>
      </header>
      <main className="p-4 print:p-0">{children}</main>
    </div>
  )
}
