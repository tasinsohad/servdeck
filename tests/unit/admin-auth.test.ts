import { describe, it, expect, vi, beforeEach } from 'vitest'

class Redirect extends Error {
  constructor(public url: string) {
    super(`NEXT_REDIRECT ${url}`)
  }
}

const state = vi.hoisted(() => ({
  claims: null as Record<string, unknown> | null,
  adminRow: null as { role: 'owner' | 'support' } | null,
  aliveSessions: ['s1'] as string[],
  nextLevel: 'aal1' as string,
}))

vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirect(url)
  },
}))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.5' }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () => ({ data: state.claims ? { claims: state.claims } : null, error: null }),
      mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { nextLevel: state.nextLevel }, error: null }) },
    },
  }),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (_name: string, args: { p_session_id: string }) => ({ data: state.aliveSessions.includes(args.p_session_id), error: null }),
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.adminRow, error: null }) }) }),
    }),
  }),
}))

import { adminFor, checkAdmin, requestIp, requireAdmin } from '@/lib/admin/auth'
import { OWNER_ONLY_MESSAGE } from '@/lib/admin/permissions'

function signIn(role: 'owner' | 'support' | null, { aal = 'aal2', hoursAgo = 1 } = {}) {
  const now = Math.floor(Date.now() / 1000)
  state.claims = {
    sub: 'u1',
    session_id: 's1',
    email: 'olive@example.com',
    aal,
    amr: [
      { method: 'totp', timestamp: now - 60 },
      { method: 'password', timestamp: now - hoursAgo * 3600 },
    ],
  }
  state.adminRow = role ? { role } : null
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
  state.adminRow = null
  state.aliveSessions = ['s1']
  state.nextLevel = 'aal1'
  delete process.env.ADMIN_REQUIRE_2FA
})

describe('checkAdmin', () => {
  it('sends a signed-out visitor to the admin login', async () => {
    expect(await checkAdmin()).toEqual({ ok: false, redirectTo: '/admin/login' })
  })

  it('treats a signed-in restaurant manager like a stranger', async () => {
    signIn(null)
    expect(await checkAdmin()).toEqual({ ok: false, redirectTo: '/admin/login' })
  })

  it('asks for the authenticator code until the session is aal2 when 2FA is required', async () => {
    process.env.ADMIN_REQUIRE_2FA = 'true'
    signIn('owner', { aal: 'aal1' })
    expect(await checkAdmin()).toEqual({ ok: false, redirectTo: '/admin/login/verify' })
  })

  it('only treats the exact value true as on', async () => {
    process.env.ADMIN_REQUIRE_2FA = '1'
    signIn('owner', { aal: 'aal1' })
    expect(await checkAdmin()).toMatchObject({ ok: true })
  })

  it('accepts aal1 when 2FA is off and the admin has no authenticator', async () => {
    signIn('owner', { aal: 'aal1' })
    expect(await checkAdmin()).toMatchObject({ ok: true, admin: { aal: 'aal1' } })
  })

  it('still asks for the code when 2FA is off but the admin has a verified authenticator', async () => {
    signIn('owner', { aal: 'aal1' })
    state.nextLevel = 'aal2'
    expect(await checkAdmin()).toEqual({ ok: false, redirectTo: '/admin/login/verify' })
  })

  it('still ends sessions older than 12 hours when 2FA is off', async () => {
    signIn('owner', { aal: 'aal1', hoursAgo: 13 })
    expect(await checkAdmin()).toEqual({ ok: false, redirectTo: '/admin/session-expired' })
  })

  it('treats a token whose session was revoked as signed out', async () => {
    signIn('owner')
    state.aliveSessions = []
    expect(await checkAdmin()).toEqual({ ok: false, redirectTo: '/admin/login' })
  })

  it('treats a token with no session id as signed out', async () => {
    signIn('owner')
    delete state.claims?.session_id
    expect(await checkAdmin()).toEqual({ ok: false, redirectTo: '/admin/login' })
  })

  it('ends sessions older than 12 hours', async () => {
    signIn('owner', { hoursAgo: 13 })
    expect(await checkAdmin()).toEqual({ ok: false, redirectTo: '/admin/session-expired' })
  })

  it('lets an aal2 admin in, with their role', async () => {
    signIn('owner')
    expect(await checkAdmin()).toMatchObject({ ok: true, admin: { userId: 'u1', email: 'olive@example.com', role: 'owner' } })
  })
})

describe('requireAdmin and adminFor', () => {
  it('redirects instead of returning', async () => {
    process.env.ADMIN_REQUIRE_2FA = 'true'
    signIn('support', { aal: 'aal1' })
    expect(await redirectTarget(requireAdmin())).toBe('/admin/login/verify')
  })

  it('sends a support admin away from an owner-only page', async () => {
    signIn('support')
    expect(await redirectTarget(requireAdmin(['owner']))).toBe('/admin')
  })

  it('refuses owner actions to support admins and allows theirs', async () => {
    signIn('support')
    expect(await adminFor('change_status')).toEqual({ ok: false, error: OWNER_ONLY_MESSAGE })
    expect(await adminFor('add_note')).toMatchObject({ ok: true, admin: { role: 'support' } })
  })

  it('reads the client IP for the audit log', async () => {
    expect(await requestIp()).toBe('203.0.113.5')
  })
})
