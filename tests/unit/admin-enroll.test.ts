import { describe, it, expect, vi, beforeEach } from 'vitest'

class Redirect extends Error {
  constructor(public url: string) {
    super(`NEXT_REDIRECT ${url}`)
  }
}

type AuthError = { code?: string; message: string }
const state = vi.hoisted(() => ({
  session: null as { userId: string; email: string; role: string; aal: string; startedAt: number } | null,
  factors: [] as { id: string; factor_type: string; status: string }[],
  listError: null as { code?: string; message: string } | null,
  enrollError: null as { code?: string; message: string } | null,
  verifyError: null as { code?: string; message: string } | null,
  blocked: false,
  unenrolled: [] as string[],
  verified: [] as unknown[],
  enrolled: [] as unknown[],
  signOutScopes: [] as unknown[],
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
  isLoginBlocked: async () => state.blocked,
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
      signOut: async (opts?: unknown) => {
        state.signOutScopes.push(opts)
        return { error: null }
      },
      mfa: {
        listFactors: async () => ({
          data: state.listError ? null : { all: state.factors, totp: state.factors.filter((f) => f.status === 'verified') },
          error: state.listError,
        }),
        unenroll: async ({ factorId }: { factorId: string }) => {
          state.unenrolled.push(factorId)
          return { error: null }
        },
        enroll: async (params: unknown) => {
          state.enrolled.push(params)
          return state.enrollError
            ? { data: null, error: state.enrollError }
            : { data: { id: 'new-factor', totp: { qr_code: '<svg/>', secret: 'ABCDEF' } }, error: null }
        },
        challengeAndVerify: async (params: unknown) => {
          state.verified.push(params)
          return { data: null, error: state.verifyError as AuthError | null }
        },
      },
    },
  }),
}))

import { finishEnrolment, startEnrolment } from '@/app/admin/(auth)/enroll/actions'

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

const FACTOR_ID = '7d3b4a52-1111-4222-8333-444455556666'

beforeEach(() => {
  state.session = { userId: 'u1', email: 'olive@example.com', role: 'owner', aal: 'aal1', startedAt: 0 }
  state.factors = []
  state.listError = null
  state.enrollError = null
  state.verifyError = null
  state.blocked = false
  state.unenrolled = []
  state.verified = []
  state.enrolled = []
  state.signOutScopes = []
  state.failed = []
  state.logins = []
})

describe('startEnrolment', () => {
  it('sends a visitor without an admin session to the login', async () => {
    state.session = null
    expect(await redirectTarget(startEnrolment({}, new FormData()))).toBe('/admin/login')
  })

  it('refuses when a verified authenticator already exists', async () => {
    state.factors = [{ id: 'f1', factor_type: 'totp', status: 'verified' }]
    expect(await redirectTarget(startEnrolment({}, new FormData()))).toBe('/admin/login/verify')
    expect(state.enrolled).toEqual([])
  })

  it('removes unverified setups before starting a new one', async () => {
    state.factors = [
      { id: 'old1', factor_type: 'totp', status: 'unverified' },
      { id: 'old2', factor_type: 'totp', status: 'unverified' },
      { id: 'phone', factor_type: 'phone', status: 'unverified' },
    ]
    expect(await startEnrolment({}, new FormData())).toEqual({ factorId: 'new-factor', qrCode: '<svg/>', secret: 'ABCDEF' })
    expect(state.unenrolled).toEqual(['old1', 'old2'])
    expect(state.enrolled).toHaveLength(1)
  })

  it('explains when authenticator apps are turned off for the project', async () => {
    state.enrollError = { code: 'mfa_totp_enroll_not_enabled', message: 'x' }
    const result = await startEnrolment({}, new FormData())
    expect(result.error).toContain('turned off for this Supabase project')
  })
})

describe('finishEnrolment', () => {
  it('turns two-step login on and opens the overview', async () => {
    expect(await redirectTarget(finishEnrolment({}, form({ factorId: FACTOR_ID, code: '123456' })))).toBe('/admin')
    expect(state.verified).toEqual([{ factorId: FACTOR_ID, code: '123456' }])
    expect(state.logins).toEqual([['u1', '203.0.113.5']])
  })

  it('logs a wrong code and asks for another', async () => {
    state.verifyError = { code: 'mfa_verification_failed', message: 'Invalid TOTP code entered' }
    expect(await finishEnrolment({}, form({ factorId: FACTOR_ID, code: '123456' }))).toEqual({
      error: "That code didn't work. Wait for the next code in your app and try again.",
    })
    expect(state.failed).toEqual([['olive@example.com', 'totp', '203.0.113.5']])
    expect(state.logins).toEqual([])
  })

  it('says to start again when the setup is gone, without counting a failed login', async () => {
    state.verifyError = { code: 'mfa_factor_not_found', message: 'Factor not found' }
    expect(await finishEnrolment({}, form({ factorId: FACTOR_ID, code: '123456' }))).toEqual({
      error: 'Start the setup again.',
      restart: true,
      factorId: FACTOR_ID,
    })
    expect(state.failed).toEqual([])
  })

  it('refuses a missing or forged factor id and a malformed code without calling Supabase', async () => {
    expect(await finishEnrolment({}, form({ factorId: 'nope', code: '123456' }))).toEqual({ error: 'Start the setup again.' })
    expect(await finishEnrolment({}, form({ factorId: FACTOR_ID, code: 'abc' }))).toEqual({
      error: 'Enter the 6-digit code from your authenticator app',
    })
    expect(state.verified).toEqual([])
  })

  it('refuses when locked out, signing out on this device only', async () => {
    state.blocked = true
    expect(await finishEnrolment({}, form({ factorId: FACTOR_ID, code: '123456' }))).toEqual({
      error: 'Too many attempts. Try again in 15 minutes.',
    })
    expect(state.signOutScopes).toEqual([{ scope: 'local' }])
    expect(state.verified).toEqual([])
  })
})
