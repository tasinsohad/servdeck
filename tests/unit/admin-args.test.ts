import { describe, it, expect } from 'vitest'
import { parseAdminArgs } from '../../scripts/admin-args.mjs'

describe('parseAdminArgs', () => {
  it('adds an owner or support admin (email lowercased)', () => {
    expect(parseAdminArgs(['Olive@Example.com', 'owner'])).toEqual({ ok: true, mode: 'add', email: 'olive@example.com', role: 'owner' })
    expect(parseAdminArgs(['sami@example.com', 'support'])).toMatchObject({ ok: true, role: 'support' })
  })

  it('removes an admin', () => {
    expect(parseAdminArgs(['--remove', 'sami@example.com'])).toEqual({ ok: true, mode: 'remove', email: 'sami@example.com' })
  })

  it('refuses a missing or unknown role and a bad email', () => {
    expect(parseAdminArgs(['olive@example.com'])).toMatchObject({ ok: false })
    expect(parseAdminArgs(['olive@example.com', 'admin'])).toMatchObject({ ok: false })
    expect(parseAdminArgs(['not-an-email', 'owner'])).toMatchObject({ ok: false })
  })

  it('refuses a staff login email', () => {
    expect(parseAdminArgs(['8801712345678@staff.servdeck.app', 'owner'])).toEqual({
      ok: false,
      error: 'admin:add: that email is reserved for staff logins',
    })
  })
})
