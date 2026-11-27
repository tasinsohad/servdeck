import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  role: 'owner' as 'owner' | 'support',
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  revalidated: [] as string[],
}))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path)
  },
  revalidateTag: () => {},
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
      return { data: null, error: null }
    },
  }),
}))

import { updatePlatformSettings } from '@/app/admin/(panel)/settings/actions'
import { OWNER_ONLY_MESSAGE } from '@/lib/admin/permissions'

const FIELDS = {
  bannerTextEn: '',
  maxTables: '30',
  maxStaff: '15',
  maxDishes: '200',
  storageMb: '100',
  aiImportsPerMonth: '5',
  reason: 'Spam sign-ups',
}

function form(fields: Record<string, string>) {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

beforeEach(() => {
  state.role = 'owner'
  state.rpc = []
  state.revalidated = []
})

describe('updatePlatformSettings', () => {
  it('is for owner admins only', async () => {
    state.role = 'support'
    expect(await updatePlatformSettings({}, form(FIELDS))).toEqual({ error: OWNER_ONLY_MESSAGE })
    expect(state.rpc).toEqual([])
  })

  it('needs banner text when the banner is on', async () => {
    expect(await updatePlatformSettings({}, form({ ...FIELDS, bannerEnabled: 'on' }))).toMatchObject({
      error: 'Write the banner text or turn the banner off',
    })
  })

  it('closes sign-ups and saves the defaults', async () => {
    expect(await updatePlatformSettings({}, form(FIELDS))).toEqual({ message: 'Settings saved.' })
    expect(state.rpc).toEqual([
      {
        fn: 'admin_update_settings',
        args: {
          p_admin_id: 'a1',
          p_signups_open: false,
          p_banner_enabled: false,
          p_banner_text_en: '',
          p_default_max_tables: 30,
          p_default_max_staff: 15,
          p_default_max_dishes: 200,
          p_default_storage_mb: 100,
          p_default_ai_imports_per_month: 5,
          p_reason: 'Spam sign-ups',
          p_ip: '203.0.113.5',
        },
      },
    ])
    expect(state.revalidated).toEqual(['/admin/settings', '/signup', '/login'])
  })
})
