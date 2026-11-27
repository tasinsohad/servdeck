import { z } from 'zod'
import { staffCallSchema } from '@/lib/help/schemas'

// get_today_overview(): "today" starts at midnight Asia/Dhaka. Money is integer poisha.

const count = z.number().int().min(0)

export const overviewStaffSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.enum(['manager', 'kitchen', 'waiter']),
  onShift: z.boolean(),
  pushDevices: count,
  lastPushAt: z.string().nullable(),
})

export const overviewSchema = z.object({
  dayStart: z.string(),
  ordersToday: count,
  revenueToday: count,
  paidTabsToday: count,
  unpaidTabsToday: count,
  openTabs: count,
  calls: z.array(staffCallSchema),
  staff: z.array(overviewStaffSchema),
})

export type Overview = z.infer<typeof overviewSchema>
export type OverviewStaff = z.infer<typeof overviewStaffSchema>

/** Throws on malformed JSON. */
export function parseOverview(data: unknown): Overview {
  return overviewSchema.parse(data)
}
