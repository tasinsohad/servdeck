import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

type Cookies = { getAll: () => { name: string; value: string }[]; setAll: (list: { name: string; value: string; options: object }[]) => void }
const state = vi.hoisted(() => ({ refreshed: [] as string[] }))

// Refreshing a sign-in = writing its cookie again under its own name.
vi.mock('@supabase/ssr', () => ({
  createServerClient: (_url: string, _key: string, options: { cookieOptions?: { name: string }; cookies: Cookies }) => ({
    auth: {
      getClaims: async () => {
        const name = options.cookieOptions?.name ?? 'sb-ref-auth-token'
        state.refreshed.push(name)
        options.cookies.setAll([{ name, value: 'new', options: { path: '/' } }])
      },
    },
  }),
}))

import { proxy } from '@/proxy'

const session = (secondsLeft: number) =>
  `base64-${Buffer.from(JSON.stringify({ expires_at: Math.floor(Date.now() / 1000) + secondsLeft })).toString('base64url')}`

function request(cookies: Record<string, string>) {
  const cookie = Object.entries(cookies).map(([name, value]) => `${name}=${value}`).join('; ')
  return new NextRequest('http://localhost/app', { headers: { cookie } })
}

beforeEach(() => {
  state.refreshed = []
})

describe('proxy with an admin inside a client’s account', () => {
  it('leaves two fresh sign-ins alone', async () => {
    await proxy(request({ 'sb-ref-auth-token': session(3000), 'sd-admin-access': session(3000) }))
    expect(state.refreshed).toEqual([])
  })

  it('refreshes only the one that is running out', async () => {
    const response = await proxy(request({ 'sb-ref-auth-token': session(3000), 'sd-admin-access': session(10) }))
    expect(state.refreshed).toEqual(['sd-admin-access'])
    expect(response.cookies.getAll().map((cookie) => cookie.name)).toEqual(['sd-admin-access'])
  })

  it('refreshes both, keeping both cookies on the response', async () => {
    const response = await proxy(request({ 'sb-ref-auth-token': session(10), 'sd-admin-access': session(10) }))
    expect(state.refreshed).toEqual(['sb-ref-auth-token', 'sd-admin-access'])
    expect(response.cookies.getAll().map((cookie) => cookie.name).sort()).toEqual(['sb-ref-auth-token', 'sd-admin-access'])
  })

  it('does nothing for a visitor who is not signed in', async () => {
    await proxy(request({ other: 'x' }))
    expect(state.refreshed).toEqual([])
  })
})
