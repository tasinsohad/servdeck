import { parseId } from '@/lib/actions'
import { AUDIT_ACTION_LABEL } from './format'
import { normalizeBdMobile } from '@/lib/phone'
import { PLANS, RESTAURANT_STATUSES, type Plan, type RestaurantStatus } from './schemas'

// Admin lists keep their filters in the URL: links can be shared, reloaded and exported.

export type SearchParams = Record<string, string | string[] | undefined>

export const RESTAURANT_SORTS = ['signup', 'activity', 'orders', 'ends', 'name'] as const
export type RestaurantSort = (typeof RESTAURANT_SORTS)[number]
export const SORT_LABEL: Record<RestaurantSort, string> = {
  signup: 'Newest sign-ups',
  activity: 'Last activity',
  orders: 'Most orders (7 days)',
  ends: 'Subscription ending soonest',
  name: 'Name (A–Z)',
}

export const SUBSCRIPTION_FILTERS = ['trial', 'ending', 'grace', 'paused', 'paid'] as const
export type SubscriptionFilter = (typeof SUBSCRIPTION_FILTERS)[number]
export const SUBSCRIPTION_FILTER_LABEL: Record<SubscriptionFilter, string> = {
  trial: 'Trial',
  ending: 'Ending soon',
  grace: 'Grace',
  paused: 'Paused',
  paid: 'Paid',
}

export const RESTAURANTS_PAGE_SIZE = 25
export const EXPORT_LIMIT = 5000

export type RestaurantQuery = {
  q: string
  status: RestaurantStatus | null
  plan: Plan | null
  subscription: SubscriptionFilter | null
  sort: RestaurantSort
  page: number
}

export function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ''
}

function oneOf<T extends string>(value: string, options: readonly T[]): T | null {
  return (options as readonly string[]).includes(value) ? (value as T) : null
}

export function parsePage(value: string): number {
  const page = Number.parseInt(value, 10)
  return Number.isInteger(page) && page >= 1 ? Math.min(page, 10000) : 1
}

export function parseRestaurantQuery(params: SearchParams): RestaurantQuery {
  return {
    q: first(params.q).trim().slice(0, 100),
    status: oneOf(first(params.status), RESTAURANT_STATUSES),
    plan: oneOf(first(params.plan), PLANS),
    subscription: oneOf(first(params.subscription), SUBSCRIPTION_FILTERS),
    sort: oneOf(first(params.sort), RESTAURANT_SORTS) ?? 'signup',
    page: parsePage(first(params.page)),
  }
}

/** "?q=…&status=…" for links, with defaults left out ("" when everything is a default). */
export function restaurantQueryString(query: RestaurantQuery, changes: Partial<RestaurantQuery> = {}): string {
  const q = { ...query, ...changes }
  const params = new URLSearchParams()
  if (q.q) params.set('q', q.q)
  if (q.status) params.set('status', q.status)
  if (q.plan) params.set('plan', q.plan)
  if (q.subscription) params.set('subscription', q.subscription)
  if (q.sort !== 'signup') params.set('sort', q.sort)
  if (q.page > 1) params.set('page', String(q.page))
  const text = params.toString()
  return text ? `?${text}` : ''
}

/** admin_list_restaurants() arguments. A search that is a Bangladeshi mobile number also matches staff phones. */
export function restaurantRpcArgs(query: RestaurantQuery, pageSize: number) {
  return {
    p_search: query.q || undefined,
    p_phone: (query.q && normalizeBdMobile(query.q)) || undefined,
    p_status: query.status ?? undefined,
    p_plan: query.plan ?? undefined,
    p_subscription: query.subscription ?? undefined,
    p_sort: query.sort,
    p_page: query.page,
    p_page_size: pageSize,
  }
}

export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize))
}

export const AUDIT_PAGE_SIZE = 50

export type AuditQuery = {
  admin: string | null
  action: string | null
  restaurant: string | null
  from: string | null
  to: string | null
  page: number
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

function day(value: string): string | null {
  if (!DAY.test(value)) return null
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null
}

export function parseAuditQuery(params: SearchParams): AuditQuery {
  const action = first(params.action)
  return {
    admin: parseId(first(params.admin)),
    action: Object.hasOwn(AUDIT_ACTION_LABEL, action) ? action : null,
    restaurant: parseId(first(params.restaurant)),
    from: day(first(params.from)),
    to: day(first(params.to)),
    page: parsePage(first(params.page)),
  }
}

/** Midnight in Dhaka (UTC+6 all year) at the start of a YYYY-MM-DD day. */
export function dhakaDayStart(day: string): string {
  return `${day}T00:00:00+06:00`
}

export function nextDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

/** admin_audit_entries() arguments: "from" is inclusive, "to" includes that whole day. */
export function auditRpcArgs(query: AuditQuery, pageSize: number) {
  return {
    p_admin_user_id: query.admin ?? undefined,
    p_action: query.action ?? undefined,
    p_restaurant_id: query.restaurant ?? undefined,
    p_from: query.from ? dhakaDayStart(query.from) : undefined,
    p_to: query.to ? dhakaDayStart(nextDay(query.to)) : undefined,
    p_page: query.page,
    p_page_size: pageSize,
  }
}

export function auditQueryString(query: AuditQuery, changes: Partial<AuditQuery> = {}): string {
  const q = { ...query, ...changes }
  const params = new URLSearchParams()
  if (q.admin) params.set('admin', q.admin)
  if (q.action) params.set('action', q.action)
  if (q.restaurant) params.set('restaurant', q.restaurant)
  if (q.from) params.set('from', q.from)
  if (q.to) params.set('to', q.to)
  if (q.page > 1) params.set('page', String(q.page))
  const text = params.toString()
  return text ? `?${text}` : ''
}
