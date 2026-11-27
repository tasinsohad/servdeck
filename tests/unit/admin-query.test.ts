import { describe, it, expect } from 'vitest'
import { pageCount, parseRestaurantQuery, restaurantQueryString, restaurantRpcArgs } from '@/lib/admin/query'

describe('restaurant list query', () => {
  it('defaults to every restaurant, newest sign-ups first, page 1', () => {
    expect(parseRestaurantQuery({})).toEqual({ q: '', status: null, plan: null, sort: 'signup', page: 1 })
  })

  it('reads valid values and ignores anything else', () => {
    expect(parseRestaurantQuery({ q: ['  Dhaka ', 'x'], status: 'suspended', plan: 'pro', sort: 'orders', page: '3' })).toEqual({
      q: 'Dhaka',
      status: 'suspended',
      plan: 'pro',
      sort: 'orders',
      page: 3,
    })
    expect(parseRestaurantQuery({ status: 'deleted', plan: 'gold', sort: 'random', page: '-2' })).toEqual({
      q: '',
      status: null,
      plan: null,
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
