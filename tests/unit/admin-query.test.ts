import { describe, it, expect } from 'vitest'
import { auditQueryString, auditRpcArgs, pageCount, parseAuditQuery, parseRestaurantQuery, restaurantQueryString, restaurantRpcArgs } from '@/lib/admin/query'

describe('restaurant list query', () => {
  it('defaults to every restaurant, newest sign-ups first, page 1', () => {
    expect(parseRestaurantQuery({})).toEqual({
      q: '',
      status: null,
      plan: null,
      subscription: null,
      sort: 'signup',
      page: 1,
    })
  })

  it('reads valid values and ignores anything else', () => {
    expect(
      parseRestaurantQuery({ q: ['  Dhaka ', 'x'], status: 'suspended', plan: 'pro', subscription: 'ending', sort: 'orders', page: '3' }),
    ).toEqual({
      q: 'Dhaka',
      status: 'suspended',
      plan: 'pro',
      subscription: 'ending',
      sort: 'orders',
      page: 3,
    })
    expect(parseRestaurantQuery({ status: 'deleted', plan: 'gold', subscription: 'free', sort: 'random', page: '-2' })).toEqual({
      q: '',
      status: null,
      plan: null,
      subscription: null,
      sort: 'signup',
      page: 1,
    })
    expect(parseRestaurantQuery({ q: 'x'.repeat(150), page: '999999' })).toMatchObject({ page: 10000 })
    expect(parseRestaurantQuery({ q: 'x'.repeat(150) }).q).toHaveLength(100)
  })

  it('builds links that leave defaults out', () => {
    const query = parseRestaurantQuery({ q: 'Dhaka Diner', status: 'active', page: '2' })
    expect(restaurantQueryString(query)).toBe('?q=Dhaka+Diner&status=active&page=2')
    expect(restaurantQueryString(query, { page: 1 })).toBe('?q=Dhaka+Diner&status=active')
    expect(restaurantQueryString(parseRestaurantQuery({}))).toBe('')
  })

  it('also searches staff phones when the search is a mobile number', () => {
    expect(restaurantRpcArgs(parseRestaurantQuery({ q: '01712-345678' }), 25)).toEqual({
      p_search: '01712-345678',
      p_phone: '+8801712345678',
      p_status: undefined,
      p_plan: undefined,
      p_subscription: undefined,
      p_sort: 'signup',
      p_page: 1,
      p_page_size: 25,
    })
    expect(restaurantRpcArgs(parseRestaurantQuery({ q: 'Dhaka' }), 25).p_phone).toBeUndefined()
  })

  it('counts pages', () => {
    expect(pageCount(0, 25)).toBe(1)
    expect(pageCount(25, 25)).toBe(1)
    expect(pageCount(26, 25)).toBe(2)
  })
})

describe('audit log query', () => {
  const ADMIN = '0a0a0a0a-0000-4000-8000-000000000001'
  const RESTAURANT = '0b0b0b0b-0000-4000-8000-000000000002'

  it('reads valid filters and drops the rest', () => {
    expect(parseAuditQuery({ admin: ADMIN, action: 'restaurant_suspended', restaurant: RESTAURANT, from: '2026-11-01', to: '2026-11-30', page: '2' })).toEqual({
      admin: ADMIN,
      action: 'restaurant_suspended',
      restaurant: RESTAURANT,
      from: '2026-11-01',
      to: '2026-11-30',
      page: 2,
    })
    expect(parseAuditQuery({ admin: 'nope', action: 'drop_table', from: '30/11/2026', to: '2026-13-45' })).toEqual({
      admin: null,
      action: null,
      restaurant: null,
      from: null,
      to: null,
      page: 1,
    })
  })

  it('turns Dhaka days into a time range that includes the whole "to" day', () => {
    expect(auditRpcArgs(parseAuditQuery({ from: '2026-11-01', to: '2026-11-30' }), 50)).toEqual({
      p_admin_user_id: undefined,
      p_action: undefined,
      p_restaurant_id: undefined,
      p_from: '2026-11-01T00:00:00+06:00',
      p_to: '2026-12-01T00:00:00+06:00',
      p_page: 1,
      p_page_size: 50,
    })
  })

  it('builds links that keep the filters', () => {
    const query = parseAuditQuery({ restaurant: RESTAURANT, action: 'note_added', page: '3' })
    expect(auditQueryString(query, { page: 1 })).toBe(`?action=note_added&restaurant=${RESTAURANT}`)
    expect(auditQueryString(query, { restaurant: null, page: 1 })).toBe('?action=note_added')
  })
})
