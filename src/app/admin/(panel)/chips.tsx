import { PLAN_LABEL, STATUS_CHIP_CLASS, STATUS_LABEL } from '@/lib/admin/format'
import type { Plan, RestaurantStatus } from '@/lib/admin/schemas'

/** Marks every admin screen so it is never mistaken for a restaurant's staff app. */
export function AdminBadge() {
  return <span className="chip bg-amber-400 text-ink">Admin</span>
}

export function StatusChip({ status, testId }: { status: RestaurantStatus; testId?: string }) {
  return (
    <span data-testid={testId} className={`chip ${STATUS_CHIP_CLASS[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  )
}

export function PlanChip({ plan }: { plan: Plan }) {
  return <span className="chip bg-mist text-neutral-700">{PLAN_LABEL[plan]}</span>
}
