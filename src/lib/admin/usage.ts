import { formatBytes, LIMIT_LABEL } from './format'
import type { LimitKind, Limits, RestaurantDetail } from './schemas'

export type UsageRow = { kind: LimitKind; label: string; used: string; max: string; percent: number }

function row(kind: LimitKind, used: number, max: number, show: (n: number) => string): UsageRow {
  const percent = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 100
  return { kind, label: LIMIT_LABEL[kind], used: show(used), max: show(max), percent }
}

/** What a restaurant uses against each limit (storage in MB; capped at 100 % for the bar). */
export function usageRows(usage: RestaurantDetail['usage'], limits: Limits): UsageRow[] {
  return [
    row('tables', usage.tables, limits.maxTables, String),
    row('staff', usage.staff, limits.maxStaff, String),
    row('dishes', usage.dishes, limits.maxDishes, String),
    row('storage', usage.storageBytes, limits.storageMb * 1048576, formatBytes),
  ]
}

export function usageTone(percent: number): string {
  if (percent >= 100) return 'bg-red-600'
  if (percent >= 80) return 'bg-amber-500'
  return 'bg-brand'
}
