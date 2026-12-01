import { describe, it, expect } from 'vitest'
import {
  signUpSchema,
  loginSchema,
  parseSettingsForm,
  tableLabelSchema,
  staffAccountSchema,
  changePasswordSchema,
} from '@/lib/validation'

function form(entries: Record<string, string>) {
  const f = new FormData()
  for (const [k, v] of Object.entries(entries)) f.set(k, v)
  return f
}

describe('signUpSchema', () => {
  const valid = { restaurantName: ' Dhaka Diner ', managerName: 'Maya', email: 'maya@example.com', password: 'longenough' }
  it('accepts and trims valid input', () => {
    const r = signUpSchema.safeParse(valid)
    expect(r.success && r.data.restaurantName).toBe('Dhaka Diner')
  })
  it('rejects a short password', () => {
    const r = signUpSchema.safeParse({ ...valid, password: 'short' })
    expect(r.success).toBe(false)
    expect(!r.success && r.error.issues[0].message).toBe('Password must be at least 8 characters')
  })
  it('rejects emails shaped like a staff login', () => {
    const r = signUpSchema.safeParse({ ...valid, email: '8801712345678@staff.example.com' })
    expect(r.success).toBe(false)
    expect(!r.success && r.error.issues[0].message).toBe("This email can't be used to sign up")
  })
  it('accepts emails that merely start with digits', () => {
    expect(signUpSchema.safeParse({ ...valid, email: '8801712@example.com' }).success).toBe(true)
  })
  it('rejects a bad email', () => {
    expect(signUpSchema.safeParse({ ...valid, email: 'nope' }).success).toBe(false)
  })
})

describe('parseSettingsForm', () => {
  it('parses a valid form; missing checkboxes are false', () => {
    const r = parseSettingsForm(form({ name: 'Cafe', defaultWaitMinutes: '25', orderingPaused: 'on' }))
    expect(r.success && r.data).toEqual({
      name: 'Cafe',
      defaultWaitMinutes: 25,
      confirmFirstOrder: false,
      orderingPaused: true,
      staffLang: 'en',
      autoLockIdleMinutes: 60,
    })
  })
  it('parses autoLockIdleMinutes as off (null) or a valid minute count, rejecting out-of-range values', () => {
    const off = parseSettingsForm(form({ name: 'Cafe', defaultWaitMinutes: '25', autoLockIdleMinutes: 'off' }))
    expect(off.success && off.data.autoLockIdleMinutes).toBeNull()
    const custom = parseSettingsForm(form({ name: 'Cafe', defaultWaitMinutes: '25', autoLockIdleMinutes: '120' }))
    expect(custom.success && custom.data.autoLockIdleMinutes).toBe(120)
    expect(parseSettingsForm(form({ name: 'Cafe', defaultWaitMinutes: '25', autoLockIdleMinutes: '10' })).success).toBe(false)
    expect(parseSettingsForm(form({ name: 'Cafe', defaultWaitMinutes: '25', autoLockIdleMinutes: '481' })).success).toBe(false)
  })
  it('reads the staff language default, English when missing', () => {
    const bn = parseSettingsForm(form({ name: 'Cafe', defaultWaitMinutes: '25', staffLang: 'bn' }))
    expect(bn.success && bn.data.staffLang).toBe('bn')
    const missing = parseSettingsForm(form({ name: 'Cafe', defaultWaitMinutes: '25' }))
    expect(missing.success && missing.data.staffLang).toBe('en')
    expect(parseSettingsForm(form({ name: 'Cafe', defaultWaitMinutes: '25', staffLang: 'fr' })).success).toBe(false)
  })
  it.each(['0', '181', '12.5', ''])('rejects wait time %s', (v) => {
    const r = parseSettingsForm(form({ name: 'Cafe', defaultWaitMinutes: v }))
    expect(r.success).toBe(false)
    expect(!r.success && r.error.issues[0].message).toMatch(/Wait time must be/)
  })
  it('rejects a blank name', () => {
    expect(parseSettingsForm(form({ name: '  ', defaultWaitMinutes: '20' })).success).toBe(false)
  })
})

describe('tableLabelSchema', () => {
  it('trims and accepts 1–30 chars', () => {
    expect(tableLabelSchema.parse('  Patio 1 ')).toBe('Patio 1')
  })
  it('rejects empty and too long', () => {
    expect(tableLabelSchema.safeParse(' ').success).toBe(false)
    expect(tableLabelSchema.safeParse('x'.repeat(31)).success).toBe(false)
  })
})

describe('loginSchema', () => {
  it('requires an identifier and a password', () => {
    expect(loginSchema.safeParse({ identifier: '01712345678', password: 'x' }).success).toBe(true)
    expect(loginSchema.safeParse({ identifier: ' ', password: 'x' }).success).toBe(false)
  })
})

describe('staffAccountSchema', () => {
  it('normalises the mobile number', () => {
    const r = staffAccountSchema.safeParse({ name: ' Rahim ', phone: '01712-345678', role: 'waiter' })
    expect(r.success && r.data).toEqual({ name: 'Rahim', phone: '+8801712345678', role: 'waiter' })
  })
  it('rejects a non-Bangladeshi number with a helpful message', () => {
    const r = staffAccountSchema.safeParse({ name: 'Rahim', phone: '12345', role: 'waiter' })
    expect(!r.success && r.error.issues[0].message).toBe('Enter a Bangladeshi mobile number like 01712-345678')
  })
  it('rejects an unknown role', () => {
    const r = staffAccountSchema.safeParse({ name: 'Rahim', phone: '01712345678', role: 'owner' })
    expect(!r.success && r.error.issues[0].message).toBe('Pick a role')
  })
})

describe('changePasswordSchema', () => {
  it('accepts matching passwords of 8+ chars', () => {
    expect(changePasswordSchema.safeParse({ password: 'newpass123', confirm: 'newpass123' }).success).toBe(true)
  })
  it('rejects a mismatch', () => {
    const r = changePasswordSchema.safeParse({ password: 'newpass123', confirm: 'newpass124' })
    expect(!r.success && r.error.issues[0].message).toBe('Passwords do not match')
  })
  it('rejects a short password', () => {
    expect(changePasswordSchema.safeParse({ password: 'short', confirm: 'short' }).success).toBe(false)
  })
})
