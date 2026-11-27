import { describe, it, expect, vi, beforeEach } from 'vitest'

class Redirect extends Error {
  constructor(public url: string) {
    super(`NEXT_REDIRECT ${url}`)
  }
}

const state = vi.hoisted(() => ({ gate: { ok: false, redirectTo: '/admin/login' } as { ok: boolean; redirectTo?: string }, signOutScopes: [] as unknown[] }))

vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirect(url)
  },
}))
vi.mock('@/lib/admin/auth', () => ({ checkAdmin: async () => state.gate }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      signOut: async (opts?: unknown) => {
        state.signOutScopes.push(opts)
        return { error: null }
      },
    },
  }),
}))

import { GET } from '@/app/admin/session-expired/route'

async function target() {
  try {
    await GET()
  } catch (e) {
    if (e instanceof Redirect) return e.url
    throw e
  }
  return null
}

beforeEach(() => {
  state.gate = { ok: false, redirectTo: '/admin/login' }
  state.signOutScopes = []
})

describe('/admin/session-expired', () => {
  it('signs an admin out on this device only and shows the expiry notice', async () => {
    state.gate = { ok: false, redirectTo: '/admin/session-expired' }
    expect(await target()).toBe('/admin/login?error=expired')
    expect(state.signOutScopes).toEqual([{ scope: 'local' }])
  })

  it('leaves everyone else signed in and just goes to the login', async () => {
    expect(await target()).toBe('/admin/login')
    expect(state.signOutScopes).toEqual([])
  })

  it('does not sign out an admin whose session is still valid', async () => {
    state.gate = { ok: true }
    expect(await target()).toBe('/admin/login')
    expect(state.signOutScopes).toEqual([])
  })

  it('does not sign out an admin who only needs the authenticator step', async () => {
    state.gate = { ok: false, redirectTo: '/admin/login/verify' }
    expect(await target()).toBe('/admin/login')
    expect(state.signOutScopes).toEqual([])
  })
})
