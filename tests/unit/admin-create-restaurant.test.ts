import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  role: 'owner' as 'owner' | 'support',
  users: [] as Record<string, unknown>[],
  createError: null as { code: string; message: string } | null,
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  rpcError: null as { message: string } | null,
  deleted: [] as string[],
  opened: [] as string[][],
  openError: null as string | null,
}))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`)
  },
}))
vi.mock('@/lib/site', () => ({ siteUrl: () => 'https://servdeck.test' }))
vi.mock('@/lib/admin/access', () => ({
  openAccount: async (...args: string[]) => {
    state.opened.push(args)
    return state.openError
  },
}))
vi.mock('@/lib/admin/auth', async () => {
  const { can, OWNER_ONLY_MESSAGE } = await vi.importActual<typeof import('@/lib/admin/permissions')>('@/lib/admin/permissions')
  return {
    adminFor: async (action: Parameters<typeof can>[1]) =>
      can(state.role, action) ? { ok: true, admin: { userId: 'a1' } } : { ok: false, error: OWNER_ONLY_MESSAGE },
    requestIp: async () => '203.0.113.5',
  }
})
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      return state.rpcError ? { data: null, error: state.rpcError } : { data: 'r1', error: null }
    },
    auth: {
      admin: {
        createUser: async (user: Record<string, unknown>) => {
          state.users.push(user)
          return state.createError ? { data: { user: null }, error: state.createError } : { data: { user: { id: 'u1' } }, error: null }
        },
        deleteUser: async (id: string) => {
          state.deleted.push(id)
          return { error: null }
        },
      },
    },
  }),
}))

import { createRestaurant, openRestaurantAccount } from '@/app/admin/(panel)/restaurants/account-actions'

function form(changes: Record<string, string> = {}) {
  const data = new FormData()
  const fields = { restaurantName: ' Dhaka Diner ', ownerName: 'Maya', ownerEmail: 'Maya@Example.com', ...changes }
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

beforeEach(() => {
  Object.assign(state, { role: 'owner', users: [], createError: null, rpc: [], rpcError: null, deleted: [], opened: [], openError: null })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('createRestaurant', () => {
  it('makes the login and the restaurant, and returns the login details once', async () => {
    const result = await createRestaurant({}, form())
    expect(state.users).toEqual([
      { email: 'maya@example.com', password: expect.any(String), email_confirm: true, user_metadata: { full_name: 'Maya' } },
    ])
    expect(state.rpc[0]).toMatchObject({
      fn: 'admin_create_restaurant',
      args: { p_admin_id: 'a1', p_owner_user_id: 'u1', p_restaurant_name: 'Dhaka Diner', p_owner_name: 'Maya', p_ip: '203.0.113.5' },
    })
    expect(result.created).toEqual({
      id: 'r1',
      name: 'Dhaka Diner',
      email: 'maya@example.com',
      tempPassword: state.users[0].password,
      loginUrl: 'https://servdeck.test/login',
    })
  })

  it('is refused for support admins', async () => {
    state.role = 'support'
    expect(await createRestaurant({}, form())).toEqual({ error: 'Only an owner admin can do that.' })
    expect(state.users).toEqual([])
  })

  it('checks the form first and keeps what was typed', async () => {
    const result = await createRestaurant({}, form({ ownerEmail: 'nope' }))
    expect(result.error).toBe('Enter a valid email')
    expect(result.values?.restaurantName).toBe(' Dhaka Diner ')
    expect((await createRestaurant({}, form({ ownerEmail: '8801712345678@x.co' }))).error).toMatch(/reserved for staff/)
    expect(state.users).toEqual([])
  })

  it('says when the email is taken', async () => {
    state.createError = { code: 'email_exists', message: 'taken' }
    expect((await createRestaurant({}, form())).error).toBe('That email already has a Servdeck account. Use another email.')
    expect(state.rpc).toEqual([])
  })

  it('removes the login when the restaurant could not be made', async () => {
    state.rpcError = { message: 'boom' }
    const result = await createRestaurant({}, form())
    expect(result.error).toBeTruthy()
    expect(result.created).toBeUndefined()
    expect(state.deleted).toEqual(['u1'])
  })
})

describe('openRestaurantAccount', () => {
  const ID = '22222222-2222-4222-8222-222222222222'

  it('opens the account and goes to the staff app', async () => {
    await expect(openRestaurantAccount(ID, {}, new FormData())).rejects.toThrow('NEXT_REDIRECT /app')
    expect(state.opened).toEqual([['a1', ID]])
  })

  it('is refused for support admins and bad ids', async () => {
    expect((await openRestaurantAccount('nope', {}, new FormData())).error).toMatch(/not found/)
    state.role = 'support'
    expect((await openRestaurantAccount(ID, {}, new FormData())).error).toBe('Only an owner admin can do that.')
    expect(state.opened).toEqual([])
  })

  it('stays on the page with the reason when it cannot open', async () => {
    state.openError = 'Reactivate this restaurant before opening its account.'
    expect(await openRestaurantAccount(ID, {}, new FormData())).toEqual({ error: state.openError })
  })
})
