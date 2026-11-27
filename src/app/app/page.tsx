import Link from 'next/link'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'

export default async function StaffHome() {
  // Layouts and pages render in parallel, so /app must not redirect a gated user (the layout shows the gate).
  const staff = await requireStaff(undefined, { allowMustChangePassword: true })
  if (staff.mustChangePassword) return null // the layout shows the gate; run no queries

  if (staff.role === 'kitchen') {
    return (
      <section className="space-y-3">
        <h1 className="text-xl font-semibold">Welcome, {staff.name}</h1>
        <p className="text-neutral-600">New orders appear on the kitchen board the moment customers place them.</p>
        <Link href="/app/kitchen" className="btn">
          Open the kitchen board
        </Link>
      </section>
    )
  }
  if (staff.role === 'waiter') {
    return (
      <section className="space-y-3">
        <h1 className="text-xl font-semibold">Welcome, {staff.name}</h1>
        <p className="text-neutral-600">
          Answer help calls, confirm new tables, serve ready orders and close paid tables from live tables. Switch
          <strong> On shift</strong> on at the top to get call alerts on your phone.
        </p>
        <Link href="/app/live" className="btn">
          Open live tables
        </Link>
      </section>
    )
  }

  const supabase = await createClient()
  const [tables, dishes, team] = await Promise.all([
    supabase.from('tables').select('id', { count: 'exact', head: true }).eq('restaurant_id', staff.restaurantId),
    supabase.from('menu_items').select('id', { count: 'exact', head: true }).eq('restaurant_id', staff.restaurantId),
    supabase.from('staff').select('id', { count: 'exact', head: true }).eq('restaurant_id', staff.restaurantId),
  ])
  const steps = [
    { label: 'Check your settings (default wait time)', href: '/app/settings', done: false },
    { label: 'Add your tables', href: '/app/tables', done: (tables.count ?? 0) > 0 },
    { label: 'Add your menu', href: '/app/menu', done: (dishes.count ?? 0) > 0 },
    { label: 'Print QR codes', href: '/app/tables/print', done: false },
    { label: 'Add kitchen and waiter accounts', href: '/app/staff', done: (team.count ?? 0) > 1 },
  ]

  return (
    <section className="max-w-lg">
      <h1 className="text-xl font-semibold">Getting started</h1>
      <ol className="mt-4 space-y-2">
        {steps.map((step) => (
          <li key={step.href} className="flex items-center gap-2">
            <span aria-hidden>{step.done ? '✅' : '⬜️'}</span>
            <Link href={step.href} className="underline">{step.label}</Link>
          </li>
        ))}
      </ol>
    </section>
  )
}
