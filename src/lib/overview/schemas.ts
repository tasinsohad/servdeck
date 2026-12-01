import { z } from 'zod'
import { staffCallSchema } from '@/lib/help/schemas'
import { TAB_KINDS } from '@/lib/orders/schemas'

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

export const closedTabSchema = z.object({
  id: z.string(),
  tableLabel: z.string(),
  openedAt: z.string(),
  closedAt: z.string(),
  rounds: count,
  orderNos: z.array(z.number().int().positive()),
  total: count,
  /** The bill's number when the tab was paid through a bill (its total is then the bill's total). */
  billNo: z.number().int().positive().nullish(),
  paid: z.boolean(),
  items: z.string(),
  // Parcels (20261204000100): tableLabel is then "P7".
  kind: z.enum(TAB_KINDS).optional(),
  parcelNo: z.number().int().positive().nullish(),
  customerName: z.string().nullish(),
})

export const customerInsightsSchema = z.object({
  guestsToday: count,
  returningToday: count,
  uniqueGuests30d: count,
  repeatGuests30d: count,
  repeatRatePct: count,
})

export const overviewSchema = z.object({
  dayStart: z.string(),
  ordersToday: count,
  ordersYesterday: count,
  revenueToday: count,
  avgTicketToday: count,
  closedTabs: z.array(closedTabSchema),
  paidTabsToday: count,
  unpaidTabsToday: count,
  openTabs: count,
  customerInsights: customerInsightsSchema.optional(),
  calls: z.array(staffCallSchema),
  staff: z.array(overviewStaffSchema),
})

export type Overview = z.infer<typeof overviewSchema>
export type CustomerInsights = z.infer<typeof customerInsightsSchema>
export type ClosedTab = z.infer<typeof closedTabSchema>
export type OverviewStaff = z.infer<typeof overviewStaffSchema>

/** Throws on malformed JSON. */
export function parseOverview(data: unknown): Overview {
  return overviewSchema.parse(data)
}
