import { describe, it, expect } from 'vitest'
import { ADMIN_ACTIONS, ADMIN_ROLE_LABEL, can, SUPPORT_ACTIONS } from '@/lib/admin/permissions'

describe('can', () => {
  it('lets owner admins do everything', () => {
    expect(ADMIN_ACTIONS.every((action) => can('owner', action))).toBe(true)
  })

  it('lets support admins read and help, but not change accounts or settings', () => {
    expect(ADMIN_ACTIONS.filter((action) => can('support', action))).toEqual([
      'send_owner_password_reset',
      'reset_staff_password',
      'add_note',
    ])
    expect(SUPPORT_ACTIONS).toHaveLength(3)
  })

  it('names the roles', () => {
    expect(ADMIN_ROLE_LABEL).toEqual({ owner: 'Owner admin', support: 'Support admin' })
  })
})
