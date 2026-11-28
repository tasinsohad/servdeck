import { describe, it, expect, vi, beforeEach } from 'vitest'

class Redirect extends Error {
  constructor(public url: string) {
    super(`NEXT_REDIRECT ${url}`)
  }
}

type RpcResult = { data?: unknown; error?: { code?: string; message: string; details?: string } | null }

const state = vi.hoisted(() => ({
  role: 'owner' as 'owner' | 'support',
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  results: {} as Record<string, RpcResult>,
  revalidated: [] as string[],
  deletedUsers: [] as string[],
  removed: [] as { bucket: string; paths: string[] }[],
}))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path)
  },
  revalidateTag: () => {},
}))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirect(url)
  },
}))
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
      const result = state.results[fn] ?? {}
      return { data: result.data ?? null, error: result.error ?? null }
    },
    auth: {
      admin: {
        deleteUser: async (id: string) => {
          state.deletedUsers.push(id)
          return { data: null, error: null }
        },
      },
    },
    storage: {
      from: (bucket: string) => ({
        remove: async (paths: string[]) => {
          state.removed.push({ bucket, paths })
          return { data: [], error: null }
        },
      }),
    },
  }),
}))

import {
  addNote,
  deleteRestaurant,
  setRestaurantFeatures,
  setRestaurantLimits,
  setRestaurantStatus,
  signOutRestaurant,
} from '@/app/admin/(panel)/restaurants/[id]/actions'
import { OWNER_ONLY_MESSAGE } from '@/lib/admin/permissions'

const RID = '0b0b0b0b-0000-4000-8000-000000000001'

function form(fields: Record<string, string>) {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

async function redirectTarget(p: Promise<unknown>) {
  try {
    await p
  } catch (e) {
    if (e instanceof Redirect) return e.url
    throw e
  }
  return null
}

beforeEach(() => {
  state.role = 'owner'
  state.rpc = []
  state.results = {}
  state.revalidated = []
  state.deletedUsers = []
  state.removed = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('restaurant account actions', () => {
  it('refuses a support admin before touching the database', async () => {
    state.role = 'support'
    expect(await setRestaurantStatus(RID, 'suspended', {}, form({ reason: 'Payment overdue' }))).toEqual({
      error: OWNER_ONLY_MESSAGE,
    })
    expect(state.rpc).toEqual([])
  })

  it('asks for a reason', async () => {
    expect(await setRestaurantStatus(RID, 'suspended', {}, form({ reason: 'x' }))).toEqual({
      error: 'Give a reason of at least 3 characters',
      values: { reason: 'x' },
    })
    expect(state.rpc).toEqual([])
  })

  it('refuses a restaurant id that is not a UUID', async () => {
    expect(await setRestaurantStatus('nope', 'suspended', {}, form({ reason: 'Payment overdue' }))).toEqual({
      error: 'Restaurant not found. It may have been deleted.',
    })
  })

  it('suspends with the admin, the reason and the IP, and refreshes the admin screens', async () => {
    expect(await setRestaurantStatus(RID, 'suspended', {}, form({ reason: '  Payment overdue ' }))).toEqual({
      message: 'Restaurant suspended.',
    })
    expect(state.rpc).toEqual([
      {
        fn: 'admin_set_restaurant_status',
        args: { p_admin_id: 'a1', p_restaurant_id: RID, p_status: 'suspended', p_reason: 'Payment overdue', p_ip: '203.0.113.5' },
      },
    ])
    expect(state.revalidated).toEqual([`/admin/restaurants/${RID}`, '/admin/restaurants', '/admin'])
  })

  it('explains a refusal from the database and keeps what was typed', async () => {
    state.results.admin_set_restaurant_status = { error: { code: 'P0001', message: 'status_unchanged' } }
    expect(await setRestaurantStatus(RID, 'suspended', {}, form({ reason: 'Again' }))).toEqual({
      error: 'The restaurant already has that status.',
      values: { reason: 'Again' },
    })
  })

  it('sets the plan and limits from the form', async () => {
    const fields = { plan: 'pro', maxTables: '50', maxStaff: '20', maxDishes: '300', storageMb: '500', aiImportsPerMonth: '10', reason: 'Upgrade to Pro' }
    expect(await setRestaurantLimits(RID, {}, form(fields))).toEqual({ message: 'Plan and limits saved.' })
    expect(state.rpc[0]).toEqual({
      fn: 'admin_set_restaurant_limits',
      args: {
        p_admin_id: 'a1',
        p_restaurant_id: RID,
        p_plan: 'pro',
        p_max_tables: 50,
        p_max_staff: 20,
        p_max_dishes: 300,
        p_storage_mb: 500,
        p_ai_imports_per_month: 10,
        p_reason: 'Upgrade to Pro',
        p_ip: '203.0.113.5',
      },
    })
  })

  it('reads the feature switches as checkboxes', async () => {
    expect(await setRestaurantFeatures(RID, {}, form({ orderingLocked: 'on', reason: 'Spam orders' }))).toEqual({
      message: 'Feature switches saved.',
    })
    expect(state.rpc[0].args).toMatchObject({ p_ai_import_enabled: false, p_ordering_locked: true })
  })

  it('lets a support admin add a note', async () => {
    state.role = 'support'
    expect(await addNote(RID, {}, form({ body: 'Owner called about QR cards' }))).toEqual({ message: 'Note added.' })
    expect(state.rpc[0]).toMatchObject({ fn: 'admin_add_note', args: { p_body: 'Owner called about QR cards' } })
  })

  it('reports how many sessions were signed out', async () => {
    state.results.admin_sign_out_restaurant = { data: 3 }
    expect(await signOutRestaurant(RID, {}, form({ reason: 'Shared password' }))).toEqual({ message: 'Signed out 3 sessions.' })
  })

  it('stops a delete when the typed name does not match', async () => {
    state.results.admin_begin_restaurant_delete = { error: { code: 'P0001', message: 'confirm_name_mismatch' } }
    expect(await deleteRestaurant(RID, {}, form({ confirmName: 'Wrong', reason: 'Owner asked' }))).toEqual({
      error: "That doesn't match the restaurant's name. Type it exactly as shown.",
      values: { confirmName: 'Wrong', reason: 'Owner asked' },
    })
    expect(state.deletedUsers).toEqual([])
  })

  it('deletes files, then logins, then the restaurant', async () => {
    state.results.admin_begin_restaurant_delete = {
      data: {
        userIds: ['u1', 'u2'],
        objects: [`${RID}/logo/a.png`, `${RID}/items/b.jpg`],
        importObjects: [`${RID}/imports/c.jpg`],
      },
    }
    expect(await redirectTarget(deleteRestaurant(RID, {}, form({ confirmName: 'Dhaka Diner', reason: 'Owner asked' })))).toBe(
      '/admin/restaurants?deleted=1',
    )
    expect(state.removed).toEqual([
      { bucket: 'menu-images', paths: [`${RID}/logo/a.png`, `${RID}/items/b.jpg`] },
      { bucket: 'menu-imports', paths: [`${RID}/imports/c.jpg`] },
    ])
    expect(state.deletedUsers).toEqual(['u1', 'u2'])
    expect(state.rpc.map((call) => call.fn)).toEqual(['admin_begin_restaurant_delete', 'admin_finish_restaurant_delete'])
  })
})
