import { z } from 'zod'
import { normalizeBdMobile } from './phone'

const name = (label: string, max: number) =>
  z.string().trim().min(1, `${label} is required`).max(max, `${label} is too long`)
const email = z.email('Enter a valid email')
// Logins shaped like 8801XXXXXXXXX@… are reserved for staff accounts (see the reserve_staff_logins migration)
const signUpEmail = email.refine((value) => !/^8801[3-9][0-9]{8}$/.test(value.split('@')[0]), {
  message: "This email can't be used to sign up",
})
const newPassword = z.string().min(8, 'Password must be at least 8 characters')

export const signUpSchema = z.object({
  restaurantName: name('Restaurant name', 120),
  managerName: name('Your name', 80),
  email: signUpEmail,
  password: newPassword,
})

export const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Enter your email or mobile number'),
  password: z.string().min(1, 'Enter your password'),
})

const waitMessage = 'Wait time must be 1–180 whole minutes'

export const settingsSchema = z.object({
  name: name('Restaurant name', 120),
  defaultWaitMinutes: z.coerce.number().int(waitMessage).min(1, waitMessage).max(180, waitMessage),
  confirmFirstOrder: z.boolean(),
  orderingPaused: z.boolean(),
  staffLang: z.enum(['en', 'bn'], { error: 'Choose English or Bangla' }),
})

export type Settings = z.infer<typeof settingsSchema>

export function parseSettingsForm(form: FormData) {
  return settingsSchema.safeParse({
    name: form.get('name') ?? '',
    defaultWaitMinutes: form.get('defaultWaitMinutes') ?? '',
    confirmFirstOrder: form.get('confirmFirstOrder') === 'on',
    orderingPaused: form.get('orderingPaused') === 'on',
    staffLang: form.get('staffLang') ?? 'en',
  })
}

export const tableLabelSchema = name('Table label', 30)

export const staffRoleSchema = z.enum(['manager', 'kitchen', 'waiter'], { error: 'Pick a role' })

const bdMobile = z.string().transform((value, ctx) => {
  const phone = normalizeBdMobile(value)
  if (!phone) {
    ctx.addIssue({ code: 'custom', message: 'Enter a Bangladeshi mobile number like 01712-345678' })
    return z.NEVER
  }
  return phone
})

export const staffAccountSchema = z.object({
  name: name('Name', 80),
  phone: bdMobile,
  role: staffRoleSchema,
})

export const changePasswordSchema = z
  .object({ password: newPassword, confirm: z.string() })
  .refine((d) => d.password === d.confirm, { message: 'Passwords do not match', path: ['confirm'] })
