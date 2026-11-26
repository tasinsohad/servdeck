import { describe, it, expect, vi, beforeEach } from 'vitest'

class Redirect extends Error {
  constructor(public url: string) {
    super(`NEXT_REDIRECT ${url}`)
  }
}

const state = vi.hoisted(() => ({
  user: null as { id: string; email: string } | null,
  row: null as Record<string, unknown> | null,
}))

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirect(url)
  },
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.row, error: null }) }) }),
    }),
  }),
}))

import { requireStaff } from '@/lib/auth/staff'

function setUser(role: 'manager' | 'waiter', mustChange: boolean) {
  state.user = { id: 'u1', email: 'a@b.co' }
  state.row = {
    id: 's1',
    name: 'Sam',
    role,
    active: true,
    must_change_password: mustChange,
    restaurant_id: 'r1',
    restaurants: { name: 'Cafe' },
  }
}

async function redirectTarget(p: Promise<unknown>) {
  try {
    await p
  } catch (e) {
    if (e instanceof Redirect) return e.url
    throw e
  }
  return null
}

beforeEach(() => {
  state.user = null
  state.row = null
})

describe('requireStaff password gate', () => {
  it('redirects a gated user to /app, with or without a role list', async () => {
    setUser('manager', true)
    expect(await redirectTarget(requireStaff())).toBe('/app')
    expect(await redirectTarget(requireStaff(['manager']))).toBe('/app')
  })

  it('applies the gate before the role check (a gated manager would pass the role check)', async () => {
    setUser('manager', true)
    // Role would be accepted, so the only reason to redirect is the gate.
    expect(await redirectTarget(requireStaff(['manager']))).toBe('/app')
    setUser('waiter', true)
    expect(await redirectTarget(requireStaff(['manager']))).toBe('/app')
  })

  it('lets a gated user through only with allowMustChangePassword', async () => {
    setUser('waiter', true)
    const staff = await requireStaff(undefined, { allowMustChangePassword: true })
    expect(staff.mustChangePassword).toBe(true)
    expect(staff.staffId).toBe('s1')
  })

  it('passes a normal manager and still enforces roles', async () => {
    setUser('manager', false)
    expect((await requireStaff(['manager'])).role).toBe('manager')
    setUser('waiter', false)
    expect(await redirectTarget(requireStaff(['manager']))).toBe('/app')
  })

  it('redirects a logged-out user to /login', async () => {
    expect(await redirectTarget(requireStaff())).toBe('/login')
  })
})
