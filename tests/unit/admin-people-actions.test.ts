import { describe, it, expect, vi, beforeEach } from 'vitest'

type DbError = { code?: string; message: string } | null

const RID = vi.hoisted(() => '0b0b0b0b-0000-4000-8000-000000000001')

const state = vi.hoisted(() => ({
  role: 'owner' as 'owner' | 'support',
  order: [] as string[],
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  rpcErrors: {} as Record<string, DbError>,
  target: null as Record<string, unknown> | null,
  owner: { user_id: 'u-owner', name: 'Maya Owner' } as { user_id: string; name: string } | null,
  ownerEmail: 'maya@example.com',
  resets: [] as { email: string; redirectTo?: string }[],
  updates: [] as { id: string; attributes: Record<string, unknown> }[],
  deleted: [] as string[],
  revalidated: [] as string[],
  failUpdate: null as { code: string; message: string } | null,
}))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path)
  },
  revalidateTag: vi.fn(),
}))
vi.mock('next/navigation', () => ({ redirect: () => {} }))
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
      state.order.push(fn)
      const data = fn === 'admin_staff_target' ? state.target : fn === 'admin_set_staff_active' ? RID : null
      return { data, error: state.rpcErrors[fn] ?? null }
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: state.target ? { restaurant_id: state.target.restaurantId } : null, error: null }),
          eq: () => ({ maybeSingle: async () => ({ data: state.owner, error: null }) }),
        }),
      }),
    }),
    auth: {
      resetPasswordForEmail: async (email: string, options: { redirectTo?: string }) => {
        state.resets.push({ email, redirectTo: options.redirectTo })
        return { data: {}, error: null }
      },
      admin: {
        getUserById: async (id: string) => ({ data: { user: { id, email: state.ownerEmail } }, error: null }),
        updateUserById: async (id: string, attributes: Record<string, unknown>) => {
          if (state.failUpdate) return { data: null, error: state.failUpdate }
          state.updates.push({ id, attributes })
          state.order.push('updateUserById')
          return { data: { user: { id } }, error: null }
        },
        deleteUser: async (id: string) => {
          state.deleted.push(id)
          return { data: null, error: null }
        },
      },
    },
  }),
}))

import {
  changeOwnerEmail,
  releaseStaffNumber,
  resetStaffPasswordAsAdmin,
  sendOwnerPasswordReset,
  setStaffActiveAsAdmin,
} from '@/app/admin/(panel)/restaurants/[id]/actions'
import { OWNER_ONLY_MESSAGE } from '@/lib/admin/permissions'

const SID = '0c0c0c0c-0000-4000-8000-000000000002'
const TARGET = { staffId: SID, userId: 'u-wasi', restaurantId: RID, name: 'Wasi Waiter', phone: '+8801712345678', role: 'waiter' }

function form(fields: Record<string, string>) {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_SITE_URL = 'http://localhost:3000'
  state.role = 'owner'
  state.rpc = []
  state.order = []
  state.rpcErrors = {}
  state.target = TARGET
  state.owner = { user_id: 'u-owner', name: 'Maya Owner' }
  state.ownerEmail = 'maya@example.com'
  state.resets = []
  state.updates = []
  state.deleted = []
  state.revalidated = []
  state.failUpdate = null
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('owner login actions', () => {
  it('lets a support admin send the owner a password-reset email, and logs it', async () => {
    state.role = 'support'
    expect(await sendOwnerPasswordReset(RID, {}, form({ reason: 'Owner called, locked out' }))).toEqual({
      message: 'Password-reset email sent to maya@example.com.',
    })
    expect(state.resets).toEqual([{ email: 'maya@example.com', redirectTo: 'http://localhost:3000/auth/recovery?next=/app' }])
    expect(state.rpc[0]).toMatchObject({
      fn: 'admin_record',
      args: { p_action: 'owner_password_reset_sent', p_restaurant_id: RID, p_target_user_id: 'u-owner' },
    })
    expect(state.rpc[1]).toMatchObject({ fn: 'admin_revoke_user_sessions', args: { p_user_id: 'u-owner' } })
  })

  it('keeps email changes for owner admins', async () => {
    state.role = 'support'
    expect(await changeOwnerEmail(RID, {}, form({ email: 'new@example.com', reason: 'Lost inbox' }))).toEqual({
      error: OWNER_ONLY_MESSAGE,
    })
    expect(state.updates).toEqual([])
  })

  it('changes the owner email and sends a reset link to the new address as its confirmation', async () => {
    expect(await changeOwnerEmail(RID, {}, form({ email: 'New@Example.com', reason: 'Lost access to old inbox' }))).toEqual({
      message: 'Email changed to new@example.com. A password-reset link was sent there.',
    })
    expect(state.updates).toEqual([{ id: 'u-owner', attributes: { email: 'new@example.com', email_confirm: false } }])
    expect(state.resets[0].email).toBe('new@example.com')
    expect(state.rpc[0]).toMatchObject({
      fn: 'admin_revoke_user_sessions',
      args: { p_admin_id: 'a1', p_user_id: 'u-owner', p_reason: 'Lost access to old inbox' },
    })
    expect(state.rpc[1].args).toMatchObject({
      p_action: 'owner_email_changed',
      p_before: { email: 'maya@example.com' },
      p_after: { email: 'new@example.com', resetEmailSent: true },
    })
  })

  it('refuses the email the owner already has', async () => {
    expect(await changeOwnerEmail(RID, {}, form({ email: 'maya@example.com', reason: 'Typo' }))).toMatchObject({
      error: "That is already the owner's email.",
    })
  })
})

describe('owner email checks', () => {
  it('refuses a staff-login-domain email', async () => {
    expect(await changeOwnerEmail(RID, {}, form({ email: '8801712345678@example.com', reason: 'Lost inbox' }))).toMatchObject({
      error: "This email is reserved for staff logins and can't be used",
    })
    expect(state.updates).toEqual([])
  })

  it('refuses an email another account already uses', async () => {
    state.failUpdate = { code: 'email_exists', message: 'exists' }
    expect(await changeOwnerEmail(RID, {}, form({ email: 'taken@example.com', reason: 'Lost inbox' }))).toMatchObject({
      error: 'Another account already uses that email.',
    })
    expect(state.resets).toEqual([])
  })
})

describe('staff login actions', () => {
  it('gives a staff member a temporary password and forces a change at next login', async () => {
    state.role = 'support'
    const result = await resetStaffPasswordAsAdmin(RID, SID, {}, form({ reason: 'Waiter forgot it' }))
    expect(result.message).toBe('Password reset for Wasi Waiter. Give them this temporary password; they choose their own at next login.')
    expect(result.tempPassword).toMatch(/^[A-Za-z0-9]{10}$/)
    expect(state.updates).toEqual([{ id: 'u-wasi', attributes: { password: result.tempPassword } }])
    expect(state.rpc.map((call) => call.fn)).toEqual(['admin_staff_target', 'admin_flag_staff_password_reset'])
  })

  it('flags the reset (and audits it) before the temporary password is set', async () => {
    await resetStaffPasswordAsAdmin(RID, SID, {}, form({ reason: 'Waiter forgot it' }))
    expect(state.order).toEqual(['admin_staff_target', 'admin_flag_staff_password_reset', 'updateUserById'])
  })

  it('sets no password when the flag was refused', async () => {
    state.rpcErrors.admin_flag_staff_password_reset = { code: '42501', message: 'not_admin' }
    await resetStaffPasswordAsAdmin(RID, SID, {}, form({ reason: 'Waiter forgot it' }))
    expect(state.updates).toEqual([])
  })

  it("explains why the owner's password can't be reset here", async () => {
    state.rpcErrors.admin_staff_target = { code: 'P0001', message: 'staff_is_owner' }
    expect(await resetStaffPasswordAsAdmin(RID, SID, {}, form({ reason: 'Owner forgot it' }))).toMatchObject({
      error: "The restaurant owner's account can't be changed here.",
    })
    expect(state.updates).toEqual([])
  })

  it('deactivates a staff member through the audited RPC', async () => {
    expect(await setStaffActiveAsAdmin(RID, SID, false, {}, form({ reason: 'Left, owner unreachable' }))).toEqual({
      message: 'Staff member deactivated. They can no longer log in.',
    })
    expect(state.rpc[0]).toEqual({
      fn: 'admin_set_staff_active',
      args: { p_admin_id: 'a1', p_staff_id: SID, p_active: false, p_reason: 'Left, owner unreachable', p_ip: '203.0.113.5' },
    })
  })

  it("releases a deactivated account's number by deleting its login", async () => {
    expect(await releaseStaffNumber(RID, SID, {}, form({ reason: 'Number moving to another restaurant' }))).toEqual({
      message: '01712-345678 can be used for a new account now.',
    })
    expect(state.deleted).toEqual(['u-wasi'])
    expect(state.rpc[1]).toMatchObject({
      fn: 'admin_record',
      args: { p_action: 'staff_login_released', p_target_label: 'Wasi Waiter (+880*******678)' },
    })
    expect(JSON.stringify(state.rpc[1].args)).not.toContain('8801712345678')
  })

  it('will not release the number of an active account', async () => {
    state.rpcErrors.admin_staff_target = { code: 'P0001', message: 'staff_still_active' }
    expect(await releaseStaffNumber(RID, SID, {}, form({ reason: 'Number moving' }))).toMatchObject({
      error: 'Deactivate this staff member before releasing their number.',
    })
    expect(state.deleted).toEqual([])
  })
})

describe('restaurant check', () => {
  const OTHER = '0d0d0d0d-0000-4000-8000-000000000009'

  it('refuses to reset a password for staff of another restaurant', async () => {
    expect(await resetStaffPasswordAsAdmin(OTHER, SID, {}, form({ reason: 'Wrong page' }))).toEqual({
      error: 'That staff member does not belong to this restaurant.',
    })
    expect(state.updates).toEqual([])
  })

  it('refuses to deactivate staff of another restaurant before changing anything', async () => {
    expect(await setStaffActiveAsAdmin(OTHER, SID, false, {}, form({ reason: 'Wrong page' }))).toEqual({
      error: 'That staff member does not belong to this restaurant.',
    })
    expect(state.rpc).toEqual([])
  })

  it('refuses to release a number of another restaurant and deletes nothing', async () => {
    expect(await releaseStaffNumber(OTHER, SID, {}, form({ reason: 'Wrong page' }))).toEqual({
      error: 'That staff member does not belong to this restaurant.',
    })
    expect(state.deleted).toEqual([])
    expect(state.rpc).toEqual([])
  })

  it('never takes the acting admin from the form', async () => {
    await setStaffActiveAsAdmin(RID, SID, false, {}, form({ reason: 'Left, owner unreachable', adminId: 'evil' }))
    expect(state.rpc[0].args.p_admin_id).toBe('a1')
  })
})
