import { describe, it, expect, vi, beforeEach } from 'vitest'

class Redirect extends Error {
  constructor(public url: string) {
    super(`NEXT_REDIRECT ${url}`)
  }
}

const state = vi.hoisted(() => ({
  claims: null as { sub: string; email: string; session_id: string } | null,
  alive: true,
  row: null as Record<string, unknown> | null,
  adminEmail: null as string | null,
  cookies: [] as { name: string; value: string }[],
}))

vi.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => state.cookies }) }))

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirect(url)
  },
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () => ({ data: state.claims ? { claims: state.claims } : null }),
      getUser: async () => ({ data: { user: state.claims ? { id: state.claims.sub, email: state.claims.email } : null } }),
    },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.row, error: null }) }) }),
    }),
  }),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async () => ({
      data: {
        alive: state.alive,
        adminEmail: state.adminEmail,
        accessExpiresAt: state.adminEmail ? '2026-12-22T14:00:00+00:00' : null,
      },
      error: null,
    }),
  }),
}))

import { requireStaff } from '@/lib/auth/staff'

function setUser(role: 'manager' | 'waiter', mustChange: boolean, status: 'active' | 'suspended' | 'closed' = 'active') {
  state.claims = { sub: 'u1', email: 'a@b.co', session_id: 'sess-1' }
  state.alive = true
  state.row = {
    id: 's1',
    name: 'Sam',
    role,
    active: true,
    must_change_password: mustChange,
    on_shift: false,
    restaurant_id: 'r1',
    restaurants: { name: 'Cafe', logo_path: null, status },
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
  state.claims = null
  state.alive = true
  state.row = null
  state.adminEmail = null
  state.cookies = []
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

  it('redirects a user with a revoked session to /login', async () => {
    setUser('manager', false)
    state.alive = false
    expect(await redirectTarget(requireStaff())).toBe('/login')
  })

  it('redirects an active user with no staff row to /login?error=no-access', async () => {
    state.claims = { sub: 'u1', email: 'a@b.co', session_id: 'sess-1' }
    state.alive = true
    state.row = null
    expect(await redirectTarget(requireStaff())).toBe('/login?error=no-access')
  })
})

describe('requireStaff restaurant status gate', () => {
  it('sends staff of a suspended restaurant to /suspended', async () => {
    setUser('manager', false, 'suspended')
    expect(await redirectTarget(requireStaff())).toBe('/suspended')
    expect(await redirectTarget(requireStaff(['manager']))).toBe('/suspended')
  })

  it('sends staff of a closed restaurant to /suspended', async () => {
    setUser('waiter', false, 'closed')
    expect(await redirectTarget(requireStaff(['waiter']))).toBe('/suspended')
  })

  it('checks the status before the password gate', async () => {
    setUser('waiter', true, 'suspended')
    expect(await redirectTarget(requireStaff(undefined, { allowMustChangePassword: true }))).toBe('/suspended')
  })
})

describe('requireStaff for an admin inside the account', () => {
  it('marks the admin, and skips the owner’s own password step', async () => {
    setUser('manager', true)
    state.adminEmail = 'olive@example.com'
    const staff = await requireStaff(['manager'])
    expect(staff.adminAccess).toEqual({ adminEmail: 'olive@example.com', expiresAt: '2026-12-22T14:00:00+00:00' })
    expect(staff.mustChangePassword).toBe(false)
  })

  it('leaves the owner’s own session unmarked', async () => {
    setUser('manager', false)
    expect((await requireStaff()).adminAccess).toBeNull()
  })

  it('goes back to the admin panel, not the login, when the access has ended', async () => {
    setUser('manager', false)
    state.adminEmail = 'olive@example.com'
    state.alive = false
    state.cookies = [{ name: 'sd-admin-access.0', value: 'x' }]
    expect(await redirectTarget(requireStaff())).toBe('/admin/access-ended')
  })
})
