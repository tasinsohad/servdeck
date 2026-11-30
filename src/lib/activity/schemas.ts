import { z } from 'zod'
import { first, parsePage, type SearchParams } from '@/lib/admin/query'

const count = z.number().int().min(0)
const optText = z.string().nullable()

export const activityRowSchema = z.object({
  id: z.number(),
  at: z.string(),
  restaurantId: optText.optional().default(null),
  restaurantName: optText.optional().default(null),
  actor: z.enum(['staff', 'guest', 'admin', 'system']),
  staffId: optText,
  staffName: optText,
  staffRole: optText,
  action: z.string(),
  targetType: z.string(),
  targetId: optText,
  targetLabel: optText,
  details: z.record(z.string(), z.unknown()).default({}),
  device: optText,
})
export type ActivityRow = z.infer<typeof activityRowSchema>

export const activityFeedSchema = z.object({
  total: count,
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  rows: z.array(activityRowSchema),
})
export type ActivityFeed = z.infer<typeof activityFeedSchema>

export const recordHistorySchema = z.object({
  targetType: z.string(),
  targetId: z.string(),
  targetLabel: optText,
  entries: z.array(activityRowSchema),
})
export type RecordHistory = z.infer<typeof recordHistorySchema>

export const restaurantUsageSchema = z.object({
  restaurantId: z.string(),
  name: z.string(),
  from: z.string(),
  to: z.string(),
  topScreens: z.array(z.object({ name: z.string(), path: z.string(), visits: count })),
  topTaps: z.array(z.object({ name: z.string(), taps: count })),
  funnel: z.object({ scans: count, menuViews: count, cartAdds: count, orders: count }),
  prints: z.object({ total: count, failed: count, bluetooth: count, browser: count }),
  errors: count,
  slowScreens: count,
  daily: z.array(
    z.object({
      day: z.string(),
      pageViews: count,
      taps: count,
      prints: count,
      errors: count,
    }),
  ),
})
export type RestaurantUsage = z.infer<typeof restaurantUsageSchema>

export const personRowSchema = z.object({
  staffId: z.string(),
  name: z.string(),
  role: z.string(),
  active: z.boolean(),
  isOwner: z.boolean(),
  actions: count,
  pageViews: count,
  signIns: count,
  firstSeenAt: optText,
  lastSeenAt: optText,
  devices: z.array(z.string()).default([]),
})
export type PersonRow = z.infer<typeof personRowSchema>

export const personListSchema = z.array(personRowSchema)

export const personActivitySchema = z.object({
  staffId: z.string(),
  restaurantId: z.string(),
  restaurantName: z.string(),
  name: z.string(),
  role: z.string(),
  active: z.boolean(),
  firstSeenAt: optText,
  lastSeenAt: optText,
  daysActive: count,
  signIns: count,
  actions: count,
  devices: z.array(z.string()).default([]),
  topScreens: z.array(z.object({ name: z.string(), visits: count })),
  topTaps: z.array(z.object({ name: z.string(), taps: count })),
  recentActions: z.array(activityRowSchema),
})
export type PersonActivity = z.infer<typeof personActivitySchema>

export const ACTIVITY_PAGE_SIZE = 50

export type ActivityQuery = {
  restaurant: string | null
  staff: string | null
  action: string | null
  search: string
  from: string | null
  to: string | null
  page: number
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

export function parseActivityQuery(params: SearchParams): ActivityQuery {
  const rest = first(params.restaurant).trim()
  const staff = first(params.staff).trim()
  const action = first(params.action).trim()
  const from = first(params.from).trim()
  const to = first(params.to).trim()
  return {
    restaurant: UUID_RE.test(rest) ? rest : null,
    staff: UUID_RE.test(staff) ? staff : null,
    action: action ? action.slice(0, 60) : null,
    search: first(params.q).trim().slice(0, 80),
    from: DAY_RE.test(from) ? from : null,
    to: DAY_RE.test(to) ? to : null,
    page: parsePage(first(params.page)),
  }
}

export function activityQueryString(query: ActivityQuery, changes: Partial<ActivityQuery> = {}): string {
  const q = { ...query, ...changes }
  const params = new URLSearchParams()
  if (q.restaurant) params.set('restaurant', q.restaurant)
  if (q.staff) params.set('staff', q.staff)
  if (q.action) params.set('action', q.action)
  if (q.search) params.set('q', q.search)
  if (q.from) params.set('from', q.from)
  if (q.to) params.set('to', q.to)
  if (q.page > 1) params.set('page', String(q.page))
  const text = params.toString()
  return text ? `?${text}` : ''
}
