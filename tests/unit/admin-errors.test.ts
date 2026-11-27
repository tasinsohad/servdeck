import { describe, it, expect, vi, beforeEach } from 'vitest'
import { adminRpcFailure, adminRpcMessage, OWNER_ONLY_MESSAGE } from '@/lib/admin/errors'
import { GENERIC_ERROR } from '@/lib/actions'

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('adminRpcMessage', () => {
  it.each([
    ['owner_only', OWNER_ONLY_MESSAGE],
    ['slug_taken', 'Another restaurant already uses that web address.'],
    ['confirm_name_mismatch', "That doesn't match the restaurant's name. Type it exactly as shown."],
    ['restaurant_has_logins', "Delete the restaurant's staff logins first, then try again."],
    ['restaurant_has_admin', "A platform admin is listed as this restaurant's staff. Remove that login's staff link first."],
    ['restaurant_has_files', 'Its files are still being removed. Try again.'],
    ['invalid_purpose', 'Unknown staff login action.'],
    ['staff_still_active', 'Deactivate this staff member before releasing their number.'],
  ])('explains %s', (message, text) => {
    expect(adminRpcMessage({ code: 'P0001', message })).toBe(text)
  })

  it('words a plan limit for the admin, not the manager', () => {
    expect(adminRpcMessage({ code: 'P0001', message: 'limit_staff', details: '15' })).toBe(
      "This restaurant's plan allows 15 active staff accounts. Raise its limit first.",
    )
  })

  it('returns null for anything else', () => {
    expect(adminRpcMessage({ code: '42P01', message: 'relation does not exist' })).toBeNull()
  })
})

describe('adminRpcFailure', () => {
  it('logs unexpected errors and shows the generic message', () => {
    expect(adminRpcFailure('admin_overview', { code: 'XX000', message: 'boom' })).toBe(GENERIC_ERROR)
    expect(console.error).toHaveBeenCalledWith('admin_overview failed', 'XX000', 'boom')
  })

  it('passes known errors through without logging them', () => {
    expect(adminRpcFailure('admin_set_restaurant_status', { message: 'status_unchanged' })).toBe(
      'The restaurant already has that status.',
    )
    expect(console.error).not.toHaveBeenCalled()
  })
})
