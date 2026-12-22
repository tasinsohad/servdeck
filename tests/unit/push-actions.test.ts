import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  error: null as { code?: string; message: string } | null,
  revalidated: [] as string[],
  adminAccess: null as object | null,
}))

vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path)
  },
  revalidateTag: () => {},
}))
vi.mock('@/lib/auth/staff', () => ({
  requireStaff: async () => ({ staffId: 's1', restaurantId: 'r1', role: 'waiter', adminAccess: state.adminAccess }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      return { data: null, error: state.error }
    },
  }),
}))

import { deletePushSubscription, savePushSubscription } from '@/app/app/push/actions'

const SUBSCRIPTION = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  expirationTime: null,
  keys: { p256dh: 'BPk', auth: 'xyz' },
}

beforeEach(() => {
  state.rpc = []
  state.error = null
  state.revalidated = []
  state.adminAccess = null
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('push subscription actions', () => {
  it("saves this browser's subscription for the signed-in staff member", async () => {
    expect(await savePushSubscription(SUBSCRIPTION)).toEqual({ message: 'Notifications are on for this phone.' })
    expect(state.rpc).toEqual([
      {
        fn: 'save_push_subscription',
        args: { p_endpoint: SUBSCRIPTION.endpoint, p_p256dh: 'BPk', p_auth: 'xyz' },
      },
    ])
    expect(state.revalidated).toEqual(['/app/staff', '/app'])
  })

  it("does not make an admin's browser ring for the restaurant", async () => {
    state.adminAccess = { adminEmail: 'olive@example.com', expiresAt: '2026-12-22T14:00:00Z' }
    expect(await savePushSubscription(SUBSCRIPTION)).toEqual({ error: 'Notifications can only be turned on by the restaurant.' })
    expect(state.rpc).toEqual([])
  })

  it('refuses a malformed subscription without calling the database', async () => {
    expect(await savePushSubscription({ endpoint: 'http://push.example.com/x' })).toEqual({
      error: 'This browser sent notification settings Servdeck cannot use.',
    })
    expect(state.rpc).toEqual([])
  })

  it('explains a refusal from the database', async () => {
    state.error = { code: '22023', message: 'invalid_subscription' }
    expect(await savePushSubscription(SUBSCRIPTION)).toEqual({
      error: "This phone's notification settings could not be saved. Try again.",
    })
  })

  it("forgets this browser's subscription", async () => {
    expect(await deletePushSubscription(SUBSCRIPTION.endpoint)).toEqual({ message: 'Notifications are off for this phone.' })
    expect(state.rpc).toEqual([{ fn: 'delete_push_subscription', args: { p_endpoint: SUBSCRIPTION.endpoint } }])
  })

  it('ignores an endpoint that is not a string', async () => {
    expect(await deletePushSubscription(42)).toEqual({
      error: 'This browser sent notification settings Servdeck cannot use.',
    })
    expect(state.rpc).toEqual([])
  })
})
