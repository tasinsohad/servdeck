import { normalizeBdMobile } from '@/lib/phone'
import { PLANS, RESTAURANT_STATUSES, type Plan, type RestaurantStatus } from './schemas'

// Admin lists keep their filters in the URL: links can be shared, reloaded and exported.

export type SearchParams = Record<string, string | string[] | undefined>

export const RESTAURANT_SORTS = ['signup', 'activity', 'orders', 'name'] as const
export type RestaurantSort = (typeof RESTAURANT_SORTS)[number]
export const SORT_LABEL: Record<RestaurantSort, string> = {
  signup: 'Newest sign-ups',
  activity: 'Last activity',
  orders: 'Most orders (7 days)',
  name: 'Name (A–Z)',
}

export const RESTAURANTS_PAGE_SIZE = 25
export const EXPORT_LIMIT = 5000

export type RestaurantQuery = {
  q: string
  status: RestaurantStatus | null
  plan: Plan | null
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
    p_sort: query.sort,
    p_page: query.page,
    p_page_size: pageSize,
  }
}

export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize))
}
