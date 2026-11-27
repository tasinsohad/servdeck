import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  role: 'owner' as 'owner' | 'support',
  orphans: [] as string[],
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  removed: [] as string[][],
}))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/admin/auth', async () => {
  const { can, OWNER_ONLY_MESSAGE } = await vi.importActual<typeof import('@/lib/admin/permissions')>('@/lib/admin/permissions')
  return {
    adminFor: async (action: Parameters<typeof can>[1]) =>
      can(state.role, action)
        ? { ok: true, admin: { userId: 'a1', email: 'olive@example.com', role: state.role, aal: 'aal2', startedAt: 0 } }
        : { ok: false, error: OWNER_ONLY_MESSAGE },
    requestIp: async () => '203.0.113.5',
  }
})
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      return { data: fn === 'admin_orphan_objects' ? state.orphans : null, error: null }
    },
    storage: {
      from: () => ({
        remove: async (paths: string[]) => {
          state.removed.push(paths)
          return { data: [], error: null }
        },
      }),
    },
  }),
}))

import { sweepOrphanFiles } from '@/app/admin/(panel)/settings/actions'
import { OWNER_ONLY_MESSAGE } from '@/lib/admin/permissions'

function form(reason: string) {
  const data = new FormData()
  data.set('reason', reason)
  return data
}

beforeEach(() => {
  state.role = 'owner'
  state.orphans = []
  state.rpc = []
  state.removed = []
})

describe('sweepOrphanFiles', () => {
  it('is for owner admins only', async () => {
    state.role = 'support'
    expect(await sweepOrphanFiles({}, form('Monthly clean-up'))).toEqual({ error: OWNER_ONLY_MESSAGE })
  })

  it('says when there is nothing to remove', async () => {
    expect(await sweepOrphanFiles({}, form('Monthly clean-up'))).toEqual({ message: 'No orphan files found.' })
    expect(state.removed).toEqual([])
  })

  it('removes the listed files and logs how many', async () => {
    state.orphans = ['r1/items/a.png', 'r2/logo/b.webp']
    expect(await sweepOrphanFiles({}, form('Monthly clean-up'))).toEqual({ message: 'Removed 2 orphan files.' })
    expect(state.removed).toEqual([['r1/items/a.png', 'r2/logo/b.webp']])
    expect(state.rpc[1]).toMatchObject({
      fn: 'admin_record',
      args: { p_action: 'storage_swept', p_reason: 'Monthly clean-up', p_after: { found: 2, removed: 2 } },
    })
  })
})
