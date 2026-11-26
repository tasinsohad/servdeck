import Link from 'next/link'
import { requireStaff } from '@/lib/auth/staff'
import { signOut } from './actions'

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaff()
  const isManager = staff.role === 'manager'
  return (
    <div className="min-h-screen">
      <header className="flex flex-wrap items-center gap-4 border-b px-4 py-3 print:hidden">
        <span className="font-semibold">{staff.restaurantName}</span>
        <nav className="flex gap-3 text-sm">
          <Link href="/app">Home</Link>
          {isManager && (
            <>
              <Link href="/app/tables">Tables</Link>
              <Link href="/app/staff">Staff</Link>
              <Link href="/app/settings">Settings</Link>
            </>
          )}
        </nav>
        <span className="ml-auto text-sm text-neutral-600">{staff.name} · {staff.role}</span>
        <form action={signOut}>
          <button className="text-sm underline">Log out</button>
        </form>
      </header>
      <main className="p-4 print:p-0">{children}</main>
    </div>
  )
}
