import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  signupsOpen: true,
  signUps: 0,
  rpcError: null as { code: string; message: string } | null,
}))

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`)
  },
}))
vi.mock('@/lib/admin/access', () => ({ leaveAccount: async () => {} }))
vi.mock('@/lib/settings-server', () => ({
  loadPublicSettings: async () => ({ signupsOpen: state.signupsOpen, banner: null }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      signUp: async () => {
        state.signUps++
        return { data: { session: { access_token: 't' }, user: { id: 'u1' } }, error: null }
      },
    },
    rpc: async () => ({ data: null, error: state.rpcError }),
  }),
}))

import { signUp } from '@/app/signup/actions'

const PAUSED = 'New restaurant sign-ups are paused right now. Please try again later.'

function form() {
  const data = new FormData()
  data.set('restaurantName', 'Dhaka Diner')
  data.set('managerName', 'Maya')
  data.set('email', 'maya@example.com')
  data.set('password', 'correct-horse-42')
  return data
}

beforeEach(() => {
  state.signupsOpen = true
  state.signUps = 0
  state.rpcError = null
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('signUp while sign-ups are closed', () => {
  it('refuses before creating a login', async () => {
    state.signupsOpen = false
    expect(await signUp({}, form())).toEqual({ error: PAUSED })
    expect(state.signUps).toBe(0)
  })

  it('explains the database refusing a restaurant because sign-ups just closed', async () => {
    state.rpcError = { code: 'P0001', message: 'signups_closed' }
    expect(await signUp({}, form())).toEqual({ error: PAUSED })
  })
})
