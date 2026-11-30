import { formatDhaka } from './format'
import type { AppUse } from './subscription-schemas'

export type AppUseRow = { label: string; value: string }

function formatWait(seconds: number | null): string {
  if (seconds === null) return '—'
  if (seconds < 60) return `${seconds}s`
  const mins = Math.floor(seconds / 60)
  const rem = seconds % 60
  return rem === 0 ? `${mins}m` : `${mins}m ${rem}s`
}

/**
 * PART 9 EXTENSION POINT: Part 9 adds active staff per day, staff sign-ins, guest funnel, prints and feature switches
 * here without changing the stats page layout.
 */
export function appUseRows(use: AppUse): AppUseRow[] {
  return [
    { label: 'Days active', value: String(use.daysActive) },
    { label: 'Active staff', value: String(use.activeStaff) },
    { label: 'Help calls', value: String(use.helpCalls) },
    { label: 'Average time to receive call', value: formatWait(use.avgReceiveSeconds) },
    { label: 'AI menu imports', value: String(use.aiImports) },
    { label: 'Last order', value: formatDhaka(use.lastOrderAt) },
  ]
}
