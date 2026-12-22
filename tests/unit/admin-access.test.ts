import { describe, it, expect, vi, beforeEach } from 'vitest'

type DbError = { code?: string; message: string }

const SESSION = '11111111-1111-4111-8111-111111111111'
const token = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`

const state = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  calls: [] as string[],
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  errors: {} as Record<string, DbError>,
  accessToken: '',
  otpError: null as DbError | null,
  setSessionError: null as DbError | null,
  claims: null as { session_id: string } | null,
}))

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => [...state.jar].map(([name, value]) => ({ name, value })),
    delete: (name: string) => state.jar.delete(name),
  }),
}))
vi.mock('@/lib/admin/auth', () => ({ requestIp: async () => '203.0.113.5' }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: {
      verifyOtp: async (params: { token_hash: string }) => {
        state.calls.push(`verifyOtp:${params.token_hash}`)
        return state.otpError
          ? { data: { session: null }, error: state.otpError }
          : { data: { session: { access_token: state.accessToken, refresh_token: 'refresh' } }, error: null }
      },
    },
  }),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.calls.push(fn)
      state.rpc.push({ fn, args })
      const data = fn === 'admin_access_target' ? { email: 'mona@example.com', lastSignInAt: '2026-12-01T10:00:00+00:00' } : null
      return { data, error: state.errors[fn] ?? null }
    },
    auth: {
      admin: {
        generateLink: async () => ({ data: { properties: { hashed_token: 'hash' } }, error: null }),
        signOut: async () => {
          state.calls.push('dropSession')
          return { error: null }
        },
      },
    },
  }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async (session: string) => ({
    auth: {
      setSession: async () => {
        state.calls.push(`setSession:${session}`)
        return { error: state.setSessionError }
      },
      getClaims: async () => ({ data: state.claims ? { claims: state.claims } : null }),
    },
  }),
}))

import { endAccessOf, leaveAccount, openAccount } from '@/lib/admin/access'

beforeEach(() => {
  state.jar = new Map([['sb-ref-auth-token', 'admin']])
  state.calls = []
  state.rpc = []
  state.errors = {}
  state.accessToken = token({ session_id: SESSION })
  state.otpError = null
  state.setSessionError = null
  state.claims = { session_id: SESSION }
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('openAccount', () => {
  it('records the session as the admin’s before the browser gets it', async () => {
    state.jar.set('sd-admin-access.0', 'old').set('sd-admin-access.1', 'old')
    expect(await openAccount('a1', 'r1')).toBeNull()
    expect(state.calls).toEqual(['admin_access_target', 'verifyOtp:hash', 'admin_start_access', 'setSession:admin-access'])
    expect(state.rpc[1].args).toEqual({
      p_admin_id: 'a1',
      p_restaurant_id: 'r1',
      p_session_id: SESSION,
      p_owner_last_sign_in_at: '2026-12-01T10:00:00+00:00',
      p_ip: '203.0.113.5',
    })
    expect([...state.jar.keys()]).toEqual(['sb-ref-auth-token']) // the last account's pieces are gone, the admin stays
  })

  it('signs nobody in when the database refuses', async () => {
    state.errors.admin_access_target = { message: 'owner_only' }
    expect(await openAccount('a1', 'r1')).toBe('Only an owner admin can do that.')
    expect(state.calls).toEqual(['admin_access_target'])
  })

  it('drops the session when it could not be recorded', async () => {
    state.errors.admin_start_access = { message: 'access_restaurant_inactive' }
    expect(await openAccount('a1', 'r1')).toBe('Reactivate this restaurant before opening its account.')
    expect(state.calls.slice(-2)).toEqual(['admin_start_access', 'dropSession'])
  })

  it('drops a session it cannot identify', async () => {
    state.accessToken = 'garbage'
    expect(await openAccount('a1', 'r1')).toBeTruthy()
    expect(state.calls).toEqual(['admin_access_target', 'verifyOtp:hash', 'dropSession'])
  })

  it('ends the access when the cookie could not be set', async () => {
    state.setSessionError = { message: 'nope' }
    expect(await openAccount('a1', 'r1')).toBeTruthy()
    expect(state.calls.at(-1)).toBe('admin_end_access')
  })
})

describe('leaving', () => {
  it('ends the session and clears only its cookies', async () => {
    state.jar.set('sd-admin-access', 'x')
    await leaveAccount()
    expect(state.rpc).toEqual([{ fn: 'admin_end_access', args: { p_session_id: SESSION, p_ip: '203.0.113.5' } }])
    expect([...state.jar.keys()]).toEqual(['sb-ref-auth-token'])
  })

  it('clears an expired cookie too', async () => {
    state.jar.set('sd-admin-access', 'x')
    state.claims = null
    await leaveAccount()
    expect(state.rpc).toEqual([])
    expect(state.jar.has('sd-admin-access')).toBe(false)
  })

  it('does nothing without an opened account', async () => {
    await leaveAccount()
    expect(state.calls).toEqual([])
  })

  it('ends everything an admin has open when they log out', async () => {
    await endAccessOf('a1')
    expect(state.rpc).toEqual([{ fn: 'admin_end_access', args: { p_admin_id: 'a1', p_ip: '203.0.113.5' } }])
  })
})
