import { describe, it, expect, vi, beforeEach } from 'vitest'

class Redirect extends Error {
  constructor(public url: string) {
    super(`NEXT_REDIRECT ${url}`)
  }
}

const state = vi.hoisted(() => ({
  signInError: null as { code: string; message: string } | null,
  adminRow: null as { role: string } | null,
  totpFactors: [] as { id: string }[],
  verifyError: null as { code: string; message: string } | null,
  session: null as { userId: string; email: string; role: string; aal: string; startedAt: number } | null,
  signedOut: 0,
  signOutScopes: [] as unknown[],
  blocked: false,
  blockChecks: [] as unknown[][],
  verified: [] as { factorId: string; code: string }[],
  failed: [] as unknown[][],
  logins: [] as unknown[][],
}))

vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirect(url)
  },
}))
vi.mock('@/lib/admin/auth', () => ({
  getAdminSession: async () => state.session,
  requestIp: async () => '203.0.113.5',
}))
vi.mock('@/lib/admin/audit', () => ({
  isLoginBlocked: async (...args: unknown[]) => {
    state.blockChecks.push(args)
    return state.blocked
  },
  recordFailedLogin: async (...args: unknown[]) => {
    state.failed.push(args)
  },
  recordLogin: async (...args: unknown[]) => {
    state.logins.push(args)
  },
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      signInWithPassword: async () =>
        state.signInError ? { data: { user: null }, error: state.signInError } : { data: { user: { id: 'u1' } }, error: null },
      signOut: async (opts?: unknown) => {
        state.signedOut++
        state.signOutScopes.push(opts)
        return { error: null }
      },
      mfa: {
        listFactors: async () => ({ data: { all: state.totpFactors, totp: state.totpFactors, phone: [] }, error: null }),
        challengeAndVerify: async (params: { factorId: string; code: string }) => {
          state.verified.push(params)
          return { data: null, error: state.verifyError }
        },
      },
    },
  }),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.adminRow, error: null }) }) }),
    }),
  }),
}))

import { adminLogIn, verifyAdminCode } from '@/app/admin/(auth)/login/actions'

function form(fields: Record<string, string>) {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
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

const LOGIN = { email: 'olive@example.com', password: 'correct-horse-42' }

beforeEach(() => {
  delete process.env.ADMIN_REQUIRE_2FA
  state.signInError = null
  state.adminRow = { role: 'owner' }
  state.totpFactors = []
  state.verifyError = null
  state.session = { userId: 'u1', email: 'olive@example.com', role: 'owner', aal: 'aal1', startedAt: 0 }
  state.signedOut = 0
  state.signOutScopes = []
  state.blocked = false
  state.blockChecks = []
  state.verified = []
  state.failed = []
  state.logins = []
})

describe('adminLogIn after the password', () => {
  it('goes straight to the overview and records the login when 2FA is off and there is no authenticator', async () => {
    expect(await redirectTarget(adminLogIn({}, form(LOGIN)))).toBe('/admin')
    expect(state.logins).toEqual([['u1', '203.0.113.5']])
  })

  it('still asks for the code when 2FA is off but an authenticator is set up', async () => {
    state.totpFactors = [{ id: 'f1' }]
    expect(await redirectTarget(adminLogIn({}, form(LOGIN)))).toBe('/admin/login/verify')
    expect(state.logins).toEqual([])
  })

  it('goes to setup when 2FA is required and none exists', async () => {
    process.env.ADMIN_REQUIRE_2FA = 'true'
    expect(await redirectTarget(adminLogIn({}, form(LOGIN)))).toBe('/admin/enroll')
  })

  it('asks for the code when 2FA is required and one exists', async () => {
    process.env.ADMIN_REQUIRE_2FA = 'true'
    state.totpFactors = [{ id: 'f1' }]
    expect(await redirectTarget(adminLogIn({}, form(LOGIN)))).toBe('/admin/login/verify')
  })
})

describe('adminLogIn', () => {
  it('logs a wrong password and says only that it was wrong', async () => {
    state.signInError = { code: 'invalid_credentials', message: 'Invalid login credentials' }
    expect(await adminLogIn({}, form(LOGIN))).toEqual({ error: 'Wrong email or password' })
    expect(state.failed).toEqual([['olive@example.com', 'password', '203.0.113.5']])
  })

  it('signs a non-admin straight out and answers the same way', async () => {
    state.adminRow = null
    expect(await adminLogIn({}, form(LOGIN))).toEqual({ error: 'Wrong email or password' })
    expect(state.signedOut).toBe(1)
    expect(state.signOutScopes).toEqual([{ scope: 'local' }])
    expect(state.failed).toEqual([['olive@example.com', 'not_admin', '203.0.113.5']])
  })

  it('checks the lockout first and refuses without trying the password', async () => {
    state.blocked = true
    state.signInError = null
    expect(await adminLogIn({}, form(LOGIN))).toEqual({ error: 'Too many attempts. Try again in 15 minutes.' })
    expect(state.blockChecks).toEqual([['olive@example.com', '203.0.113.5']])
    expect(state.signOutScopes).toEqual([{ scope: 'local' }])
    expect(state.failed).toEqual([])
  })

  it('gives the same lockout answer for an email that does not exist', async () => {
    state.blocked = true
    state.adminRow = null
    expect(await adminLogIn({}, form({ email: 'ghost@example.com', password: 'whatever-123' }))).toEqual({
      error: 'Too many attempts. Try again in 15 minutes.',
    })
  })

  it('asks an admin with an authenticator for the code', async () => {
    state.totpFactors = [{ id: 'f1' }]
    expect(await redirectTarget(adminLogIn({}, form(LOGIN)))).toBe('/admin/login/verify')
  })

  it('sends an admin without an authenticator to set one up (2FA required)', async () => {
    process.env.ADMIN_REQUIRE_2FA = 'true'
    expect(await redirectTarget(adminLogIn({}, form(LOGIN)))).toBe('/admin/enroll')
  })
})

describe('verifyAdminCode', () => {
  it('refuses a malformed code without calling Supabase', async () => {
    expect(await verifyAdminCode({}, form({ code: '12ab' }))).toEqual({
      error: 'Enter the 6-digit code from your authenticator app',
    })
    expect(state.verified).toEqual([])
  })

  it('logs a wrong code', async () => {
    state.totpFactors = [{ id: 'f1' }]
    state.verifyError = { code: 'mfa_verification_failed', message: 'Invalid TOTP code entered' }
    expect(await verifyAdminCode({}, form({ code: '123456' }))).toEqual({
      error: "That code didn't work. Wait for the next code in your app and try again.",
    })
    expect(state.failed).toEqual([['olive@example.com', 'totp', '203.0.113.5']])
  })

  it('refuses when locked out, signs out locally and does not verify the code', async () => {
    state.totpFactors = [{ id: 'f1' }]
    state.blocked = true
    expect(await verifyAdminCode({}, form({ code: '123456' }))).toEqual({
      error: 'Too many attempts. Try again in 15 minutes.',
    })
    expect(state.blockChecks).toEqual([['olive@example.com', '203.0.113.5']])
    expect(state.signOutScopes).toEqual([{ scope: 'local' }])
    expect(state.verified).toEqual([])
  })

  it('records the login and opens the overview', async () => {
    state.totpFactors = [{ id: 'f1' }]
    expect(await redirectTarget(verifyAdminCode({}, form({ code: '123456' })))).toBe('/admin')
    expect(state.verified).toEqual([{ factorId: 'f1', code: '123456' }])
    expect(state.logins).toEqual([['u1', '203.0.113.5']])
  })
})
