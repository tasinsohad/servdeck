const BD_MOBILE = /^01[3-9]\d{8}$/
const BANGLA_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
}

/** Normalises a Bangladeshi mobile number to E.164 (+8801XXXXXXXXX), or returns null. */
export function normalizeBdMobile(input: string): string | null {
  const ascii = input.replace(/[০-৯]/g, (d) => BANGLA_DIGITS[d] ?? d)
  let digits = ascii.replace(/[\s\-().]/g, '')
  if (digits.startsWith('+')) digits = digits.slice(1)
  if (!/^\d+$/.test(digits)) return null
  if (digits.startsWith('880')) digits = digits.slice(2)
  else if (/^1[3-9]\d{8}$/.test(digits)) digits = `0${digits}`
  return BD_MOBILE.test(digits) ? `+88${digits}` : null
}

export function staffEmailDomain(): string {
  const raw = process.env.STAFF_LOGIN_EMAIL_DOMAIN?.trim()
  return raw || 'staff.servdeck.app'
}

/** The hidden Supabase Auth email for a manager-created staff account. */
export function staffLoginEmail(e164: string, domain: string = staffEmailDomain()): string {
  return `${e164.replace(/^\+/, '')}@${domain}`
}

/** What the login form typed (email or mobile number) → the email Supabase Auth knows. */
export function loginEmailFor(identifier: string, domain: string = staffEmailDomain()): string | null {
  const value = identifier.trim()
  if (value.includes('@')) return value.toLowerCase()
  const phone = normalizeBdMobile(value)
  return phone ? staffLoginEmail(phone, domain) : null
}

export function formatBdMobile(e164: string): string {
  const local = e164.replace(/^\+88/, '')
  return `${local.slice(0, 5)}-${local.slice(5)}`
}
