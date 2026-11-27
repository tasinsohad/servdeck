import { describe, it, expect, vi, beforeEach } from 'vitest'

class Redirect extends Error {
  constructor(public url: string) {
    super(`NEXT_REDIRECT ${url}`)
  }
}

const state = vi.hoisted(() => ({ admin: null as { userId: string } | null, signOutScopes: [] as unknown[] }))

vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirect(url)
  },
}))
vi.mock('@/lib/admin/auth', () => ({ getAdminSession: async () => state.admin }))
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
  state.admin = null
  state.signOutScopes = []
})

describe('/admin/session-expired', () => {
  it('signs an admin out on this device only and shows the expiry notice', async () => {
    state.admin = { userId: 'u1' }
    expect(await target()).toBe('/admin/login?error=expired')
    expect(state.signOutScopes).toEqual([{ scope: 'local' }])
  })

  it('leaves everyone else signed in and just goes to the login', async () => {
    expect(await target()).toBe('/admin/login')
    expect(state.signOutScopes).toEqual([])
  })
})
