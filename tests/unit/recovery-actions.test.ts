import { describe, it, expect, vi, beforeEach } from 'vitest'

class Redirect extends Error {
  constructor(public url: string) {
    super(`NEXT_REDIRECT ${url}`)
  }
}

const state = vi.hoisted(() => ({
  user: { email: 'olive@example.com' } as { email: string } | null,
  factors: [] as { id: string }[],
  verifyError: null as { code?: string; message: string } | null,
  updateError: null as { code?: string; message: string } | null,
  blocked: false,
  verified: [] as unknown[],
  updated: [] as unknown[],
  signOutScopes: [] as unknown[],
  failed: [] as unknown[][],
}))

vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirect(url)
  },
}))
vi.mock('@/lib/admin/access', () => ({ leaveAccount: async () => {} }))
vi.mock('@/lib/admin/auth', () => ({ requestIp: async () => '203.0.113.5' }))
vi.mock('@/lib/admin/audit', () => ({
  isLoginBlocked: async () => state.blocked,
  recordFailedLogin: async (...args: unknown[]) => {
    state.failed.push(args)
  },
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: state.user } }),
      signOut: async (opts?: unknown) => {
        state.signOutScopes.push(opts)
        return { error: null }
      },
      updateUser: async (params: unknown) => {
        state.updated.push(params)
        return { error: state.updateError }
      },
      mfa: {
        listFactors: async () => ({ data: { totp: state.factors } }),
        challengeAndVerify: async (params: unknown) => {
          state.verified.push(params)
          return { error: state.verifyError }
        },
      },
    },
  }),
}))

import { setNewPassword } from '@/app/auth/recovery/actions'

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

const PASSWORDS = { password: 'a-new-password-42', confirm: 'a-new-password-42' }

beforeEach(() => {
  state.user = { email: 'olive@example.com' }
  state.factors = []
  state.verifyError = null
  state.updateError = null
  state.blocked = false
  state.verified = []
  state.updated = []
  state.signOutScopes = []
  state.failed = []
})

describe('setNewPassword', () => {
  it('saves the password and goes to the staff app by default', async () => {
    expect(await redirectTarget(setNewPassword('/app', {}, form(PASSWORDS)))).toBe('/app')
    expect(state.updated).toEqual([{ password: 'a-new-password-42' }])
  })

  it('only ever redirects to a safe target', async () => {
    expect(await redirectTarget(setNewPassword('/admin', {}, form(PASSWORDS)))).toBe('/admin')
    expect(await redirectTarget(setNewPassword('https://evil.example.com', {}, form(PASSWORDS)))).toBe('/app')
    expect(await redirectTarget(setNewPassword('//evil.example.com', {}, form(PASSWORDS)))).toBe('/app')
    expect(await redirectTarget(setNewPassword('/admin/', {}, form(PASSWORDS)))).toBe('/app')
  })

  it('asks for the authenticator code when the account needs aal2', async () => {
    state.updateError = { code: 'insufficient_aal', message: 'AAL2 session is required' }
    expect(await setNewPassword('/admin', {}, form(PASSWORDS))).toEqual({
      error: 'Enter the 6-digit code from your authenticator app to finish.',
      needsCode: true,
    })
  })

  it('verifies the code, then saves the password', async () => {
    state.factors = [{ id: 'f1' }]
    expect(await redirectTarget(setNewPassword('/admin', { needsCode: true }, form({ ...PASSWORDS, code: '123456' })))).toBe('/admin')
    expect(state.verified).toEqual([{ factorId: 'f1', code: '123456' }])
    expect(state.updated).toHaveLength(1)
  })

  it('logs a wrong code as a failed authenticator attempt and keeps asking', async () => {
    state.factors = [{ id: 'f1' }]
    state.verifyError = { code: 'mfa_verification_failed', message: 'Invalid TOTP code entered' }
    expect(await setNewPassword('/admin', { needsCode: true }, form({ ...PASSWORDS, code: '123456' }))).toEqual({
      error: "That code didn't work. Wait for the next code in your app and try again.",
      needsCode: true,
    })
    expect(state.failed).toEqual([['olive@example.com', 'totp', '203.0.113.5']])
    expect(state.updated).toEqual([])
  })

  it('refuses a code while locked out, signing out on this device only', async () => {
    state.blocked = true
    expect(await setNewPassword('/admin', { needsCode: true }, form({ ...PASSWORDS, code: '123456' }))).toEqual({
      error: 'Too many attempts. Try again in 15 minutes.',
    })
    expect(state.signOutScopes).toEqual([{ scope: 'local' }])
    expect(state.verified).toEqual([])
  })

  it('says the link expired when nobody is signed in', async () => {
    state.user = null
    const result = await setNewPassword('/app', {}, form(PASSWORDS))
    expect(result.error).toContain('expired')
  })
})
