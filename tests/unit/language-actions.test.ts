import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  rpc: [] as { fn: string; args: unknown }[],
  rpcError: null as { code: string; message: string } | null,
  cookies: [] as { name: string; value: string; options: unknown }[],
  revalidated: [] as string[],
}))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: (path: string) => state.revalidated.push(path) }))
vi.mock('next/navigation', () => ({ redirect: () => {} }))
vi.mock('next/headers', () => ({
  cookies: async () => ({ set: (name: string, value: string, options: unknown) => state.cookies.push({ name, value, options }) }),
}))
vi.mock('@/lib/auth/staff', () => ({
  requireStaff: async () => ({ staffId: 's1', restaurantId: 'r1', lang: 'en', restaurantLang: 'bn' }),
  getCurrentStaff: async () => null,
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: unknown) => {
      state.rpc.push({ fn, args })
      return { data: null, error: state.rpcError }
    },
  }),
}))

import { setMyLanguage } from '@/app/app/actions'
import { setAuthLanguage } from '@/app/language-actions'

beforeEach(() => {
  state.rpc = []
  state.rpcError = null
  state.cookies = []
  state.revalidated = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('setMyLanguage', () => {
  it('saves Bangla on the account, remembers it for the login page and refreshes the staff app', async () => {
    expect(await setMyLanguage('bn')).toEqual({})
    expect(state.rpc).toEqual([{ fn: 'set_my_language', args: { p_lang: 'bn' } }])
    expect(state.cookies[0]).toMatchObject({ name: 'staff_lang', value: 'bn' })
    expect(state.revalidated).toEqual(['/app'])
  })
  it('"Restaurant default" clears the personal choice and remembers the restaurant language for the login page', async () => {
    await setMyLanguage('default')
    expect(state.rpc).toEqual([{ fn: 'set_my_language', args: { p_lang: null } }])
    expect(state.cookies[0]).toMatchObject({ name: 'staff_lang', value: 'bn' })
  })
  it('refuses anything else without calling the database', async () => {
    expect(await setMyLanguage('fr' as never)).toEqual({ error: 'Choose English or Bangla' })
    expect(state.rpc).toEqual([])
  })
  it('reports a database failure in general words', async () => {
    state.rpcError = { code: 'XX000', message: 'boom' }
    expect((await setMyLanguage('bn')).error).toBeTruthy()
    expect(state.cookies).toEqual([])
    expect(state.revalidated).toEqual([])
  })
})

describe('setAuthLanguage', () => {
  it('remembers the choice on this phone for a year', async () => {
    await setAuthLanguage('bn')
    expect(state.cookies[0]).toMatchObject({ name: 'staff_lang', value: 'bn' })
    expect(state.cookies[0].options).toMatchObject({ maxAge: 60 * 60 * 24 * 365, sameSite: 'lax', path: '/' })
  })
  it('ignores anything that is not a language', async () => {
    await setAuthLanguage('xx' as never)
    expect(state.cookies).toEqual([])
  })
})
