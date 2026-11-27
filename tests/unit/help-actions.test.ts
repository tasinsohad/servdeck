import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  error: null as { code?: string; message: string } | null,
  revalidated: [] as string[],
  roles: [] as unknown[],
}))

vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path)
  },
  revalidateTag: () => {},
}))
vi.mock('@/lib/auth/staff', () => ({
  requireStaff: async (roles?: unknown) => {
    state.roles.push(roles)
    return { staffId: 's1', restaurantId: 'r1', role: 'waiter' }
  },
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      return { data: null, error: state.error }
    },
  }),
}))

import { claimHelpCall, completeHelpCall, setOnShift } from '@/app/app/help/actions'

const CALL = '0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'
const form = new FormData()

beforeEach(() => {
  state.rpc = []
  state.error = null
  state.revalidated = []
  state.roles = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('help call actions', () => {
  it('lets a waiter or manager take a call and refreshes the screens that list calls', async () => {
    expect(await claimHelpCall(CALL, {}, form)).toEqual({})
    expect(state.roles).toEqual([['waiter', 'manager']])
    expect(state.rpc).toEqual([{ fn: 'claim_help_call', args: { p_call_id: CALL } }])
    expect(state.revalidated).toEqual(['/app/live', '/app'])
  })

  it('says when someone else took the call first', async () => {
    state.error = { code: 'P0001', message: 'call_not_open' }
    expect(await claimHelpCall(CALL, {}, form)).toEqual({ error: 'This call was already taken or finished.' })
  })

  it('refuses a malformed id without calling the database', async () => {
    expect(await claimHelpCall('nope', {}, form)).toEqual({ error: 'Call not found. It may already be finished.' })
    expect(state.rpc).toEqual([])
  })

  it('marks a call done', async () => {
    expect(await completeHelpCall(CALL, {}, form)).toEqual({})
    expect(state.rpc).toEqual([{ fn: 'complete_help_call', args: { p_call_id: CALL } }])
  })

  it('switches the signed-in staff member on shift', async () => {
    expect(await setOnShift(true, {}, form)).toEqual({})
    expect(state.rpc).toEqual([{ fn: 'set_my_on_shift', args: { p_on_shift: true } }])
    expect(state.revalidated).toEqual(['/app'])
  })

  it('refuses anything but on or off', async () => {
    expect(await setOnShift('yes' as unknown as boolean, {}, form)).toEqual({ error: 'Choose on shift or off shift.' })
    expect(state.rpc).toEqual([])
  })
})
