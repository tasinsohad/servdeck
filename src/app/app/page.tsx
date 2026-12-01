import Link from 'next/link'
import { CheckIcon } from '@/components/icons'
import { requireStaff } from '@/lib/auth/staff'
import { staffText } from '@/lib/i18n/staff'
import { createClient } from '@/lib/supabase/server'
import { OverviewDashboard, loadDashboard } from './overview/overview-dashboard'
import { ShiftSettingsCard } from './shift-settings-card'

export default async function StaffHome() {
  // Layouts and pages render in parallel, so /app must not redirect a gated user (the layout shows the gate).
  const staff = await requireStaff(undefined, { allowMustChangePassword: true })
  if (staff.mustChangePassword) return null // the layout shows the gate; run no queries
  const t = staffText(staff.lang)

  if (staff.role === 'kitchen') {
    return (
      <section className="card max-w-lg space-y-3 p-4 sm:p-6">
        <h1 className="page-title">{t.overview.homeWelcome(staff.name)}</h1>
        <p className="text-neutral-600">{t.overview.homeKitchenText}</p>
        <Link href="/app/kitchen" prefetch={true} className="btn">
          {t.overview.homeOpenKitchen}
        </Link>
      </section>
    )
  }
  if (staff.role === 'waiter') {
    return (
      <div className="space-y-6">
        <section className="card max-w-lg space-y-3 p-4 sm:p-6">
          <h1 className="page-title">{t.overview.homeWelcome(staff.name)}</h1>
          <p className="text-neutral-600">
            {t.overview.homeWaiterBefore} <strong>{t.overview.homeOnShift}</strong> {t.overview.homeWaiterAfter}
          </p>
          <Link href="/app/live" prefetch={true} className="btn">
            {t.overview.homeOpenLive}
          </Link>
        </section>
        <ShiftSettingsCard
          onShift={staff.onShift}
          shiftSource={staff.shiftSource}
          shiftStart={staff.shiftStart}
          shiftEnd={staff.shiftEnd}
          defaultShiftStart={staff.defaultShiftStart}
          defaultShiftEnd={staff.defaultShiftEnd}
          effectiveShiftStart={staff.effectiveShiftStart}
          effectiveShiftEnd={staff.effectiveShiftEnd}
          usesDefaultShift={staff.usesDefaultShift}
        />
      </div>
    )
  }

  const supabase = await createClient()
  const [tables, dishes, team, dashboard] = await Promise.all([
    supabase.from('tables').select('id', { count: 'exact', head: true }).eq('restaurant_id', staff.restaurantId),
    supabase.from('menu_items').select('id', { count: 'exact', head: true }).eq('restaurant_id', staff.restaurantId),
    supabase.from('staff').select('id', { count: 'exact', head: true }).eq('restaurant_id', staff.restaurantId),
    loadDashboard(supabase, staff.restaurantId),
  ])
  const steps = [
    { label: t.overview.stepSettings, href: '/app/settings', done: false },
    { label: t.overview.stepTables, href: '/app/tables', done: (tables.count ?? 0) > 0 },
    { label: t.overview.stepMenu, href: '/app/menu', done: (dishes.count ?? 0) > 0 },
    { label: t.overview.stepQr, href: '/app/tables/print', done: false },
    { label: t.overview.stepStaff, href: '/app/staff', done: (team.count ?? 0) > 1 },
  ]

  // Setup guidance stays on top only while something is left to set up (settings and QR printing can't be
  // detected, so they don't keep it open).
  const setUp = steps.filter((step) => step.href === '/app/tables' || step.href === '/app/menu' || step.href === '/app/staff').every((step) => step.done)

  return (
    <div className="space-y-6">
      {!setUp && (
        <section className="max-w-lg space-y-4">
          <h2 className="page-title">{t.overview.gettingStarted}</h2>
          <ol className="card divide-y divide-line">
            {steps.map((step) => (
              <li key={step.href} className="flex items-center gap-3 px-4 py-3">
                <span
                  aria-hidden
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                    step.done ? 'bg-brand text-white' : 'border border-neutral-300 bg-white'
                  }`}
                >
                  {step.done && <CheckIcon className="h-3.5 w-3.5" />}
                </span>
                <span className="sr-only">{step.done ? t.overview.done : t.overview.toDo}</span>
                <Link href={step.href} className="text-sm font-medium text-ink underline-offset-2 hover:underline">{step.label}</Link>
              </li>
            ))}
          </ol>
        </section>
      )}
      <OverviewDashboard lang={staff.lang} data={dashboard} restaurantId={staff.restaurantId} tableCount={tables.error ? null : (tables.count ?? null)} />
    </div>
  )
}
