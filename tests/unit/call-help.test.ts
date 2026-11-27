import { describe, it, expect, vi, beforeEach } from 'vitest'

type DbError = { code?: string; message: string }

const state = vi.hoisted(() => ({
  data: null as unknown,
  error: null as DbError | null,
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  after: [] as (() => unknown)[],
  pushed: [] as unknown[],
}))

vi.mock('next/server', () => ({
  after: (task: () => unknown) => {
    state.after.push(task)
  },
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      return { data: state.data, error: state.error }
    },
  }),
}))
vi.mock('@/lib/push/notify', () => ({
  notifyHelpCall: async (call: unknown) => {
    state.pushed.push(call)
  },
}))

import { callHelp } from '@/app/t/[qrCode]/help-actions'

const CODE = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001'
const CALL = {
  id: 'c1',
  type: 'water',
  status: 'open',
  createdAt: '2026-11-29T10:00:00+00:00',
  claimedAt: null,
  doneAt: null,
}

beforeEach(() => {
  state.data = { call: CALL, duplicate: false, restaurantId: 'r1', tableLabel: 'T1' }
  state.error = null
  state.rpc = []
  state.after = []
  state.pushed = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('callHelp', () => {
  it('records the call with the service role and returns it', async () => {
    expect(await callHelp(CODE, 'water')).toEqual({ ok: true, call: CALL })
    expect(state.rpc).toEqual([{ fn: 'call_help', args: { p_code: CODE, p_type: 'water' } }])
  })

  it('pushes a new call to the floor once the response has gone out', async () => {
    await callHelp(CODE, 'water')
    expect(state.pushed).toEqual([])
    expect(state.after).toHaveLength(1)
    await state.after[0]()
    expect(state.pushed).toEqual([{ restaurantId: 'r1', callId: 'c1', tableLabel: 'T1', type: 'water' }])
  })

  it('does not push again for a repeated tap', async () => {
    state.data = { call: CALL, duplicate: true, restaurantId: 'r1', tableLabel: 'T1' }
    expect(await callHelp(CODE, 'water')).toEqual({ ok: true, call: CALL })
    expect(state.after).toEqual([])
  })

  it.each([
    ['help_too_soon', 'too_soon'],
    ['help_rate_limited', 'rate_limited'],
    ['table_inactive', 'inactive'],
    ['invalid_type', 'invalid'],
  ])('turns %s into %s', async (message, error) => {
    state.error = { code: 'P0001', message }
    expect(await callHelp(CODE, 'water')).toEqual({ ok: false, error })
    expect(console.error).not.toHaveBeenCalled()
  })

  it('refuses an unknown type without calling the database', async () => {
    expect(await callHelp(CODE, 'coffee')).toEqual({ ok: false, error: 'invalid' })
    expect(state.rpc).toEqual([])
  })

  it('treats an over-long code as inactive without calling the database', async () => {
    expect(await callHelp('a'.repeat(65), 'water')).toEqual({ ok: false, error: 'inactive' })
    expect(state.rpc).toEqual([])
  })

  it('hides unexpected database errors', async () => {
    state.error = { code: 'XX000', message: 'connection reset' }
    expect(await callHelp(CODE, 'water')).toEqual({ ok: false, error: 'failed' })
    expect(console.error).toHaveBeenCalledWith('call help failed', 'XX000', 'connection reset')
  })

  it('hides a malformed reply', async () => {
    state.data = { call: { id: 'c1' }, duplicate: false }
    expect(await callHelp(CODE, 'water')).toEqual({ ok: false, error: 'failed' })
  })
})
