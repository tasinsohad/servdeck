import { describe, it, expect } from 'vitest'
import {
  checkbox,
  limitsFormSchema,
  ownerEmailFormSchema,
  profileFormSchema,
  reasonSchema,
  settingsFormSchema,
  totpCodeSchema,
} from '@/lib/admin/forms'

const issue = (result: { success: boolean; error?: { issues: { message: string }[] } }) => result.error?.issues[0]?.message

describe('admin form rules', () => {
  it('asks for a reason of at least 3 characters, trimmed', () => {
    expect(reasonSchema.parse('  Unpaid  ')).toBe('Unpaid')
    expect(issue(reasonSchema.safeParse(' no '))).toBe('Give a reason of at least 3 characters')
  })

  it('accepts only 6-digit authenticator codes', () => {
    expect(totpCodeSchema.parse(' 012345 ')).toBe('012345')
    expect(totpCodeSchema.safeParse('12345').success).toBe(false)
    expect(totpCodeSchema.safeParse('12a456').success).toBe(false)
  })

  it('reads limits typed into number fields and names the field that is out of range', () => {
    const base = { plan: 'pro', maxTables: '50', maxStaff: '20', maxDishes: '300', storageMb: '500', aiImportsPerMonth: '0', reason: 'Upgrade' }
    expect(limitsFormSchema.parse(base)).toMatchObject({ plan: 'pro', maxTables: 50, aiImportsPerMonth: 0 })
    expect(issue(limitsFormSchema.safeParse({ ...base, maxStaff: '501' }))).toBe('Max staff must be 1–500')
  })

  it('lowercases the web address and refuses spaces', () => {
    const base = { name: 'Dhaka Diner', ownerName: 'Maya', reason: 'Renamed' }
    expect(profileFormSchema.parse({ ...base, slug: 'Dhaka-Diner' }).slug).toBe('dhaka-diner')
    expect(profileFormSchema.safeParse({ ...base, slug: 'dhaka diner' }).success).toBe(false)
  })

  it('needs banner text when the banner is on', () => {
    const base = {
      signupsOpen: true,
      bannerEnabled: true,
      bannerTextEn: '  ',
      maxTables: '30',
      maxStaff: '15',
      maxDishes: '200',
      storageMb: '100',
      aiImportsPerMonth: '5',
      reason: 'Maintenance',
    }
    expect(issue(settingsFormSchema.safeParse(base))).toBe('Write the banner text or turn the banner off')
    expect(settingsFormSchema.safeParse({ ...base, bannerEnabled: false }).success).toBe(true)
  })

  it('refuses an owner email shaped like a staff login', () => {
    expect(ownerEmailFormSchema.safeParse({ email: '8801712345678@example.com', reason: 'Lost inbox' }).success).toBe(false)
    expect(ownerEmailFormSchema.parse({ email: 'Maya@Example.com', reason: 'Lost inbox' }).email).toBe('maya@example.com')
  })

  it('reads checkboxes', () => {
    const form = new FormData()
    form.set('signupsOpen', 'on')
    expect(checkbox(form, 'signupsOpen')).toBe(true)
    expect(checkbox(form, 'bannerEnabled')).toBe(false)
  })
})
