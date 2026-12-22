import { z } from 'zod'
import { PLANS } from './schemas'

// The fields of every admin form. Server actions parse with these; the database checks the same ranges again.

export const reasonSchema = z
  .string()
  .trim()
  .min(3, 'Give a reason of at least 3 characters')
  .max(500, 'Keep the reason under 500 characters')

export const totpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app')

export const adminLoginSchema = z.object({
  email: z.email('Enter your email'),
  password: z.string().min(1, 'Enter your password'),
})

function whole(label: string, min: number, max: number) {
  const range = `${label} must be ${min}–${max}`
  return z.coerce
    .number({ error: `${label} must be a number` })
    .int(`${label} must be a whole number`)
    .min(min, range)
    .max(max, range)
}

const limits = {
  maxTables: whole('Max tables', 1, 1000),
  maxStaff: whole('Max staff', 1, 500),
  maxDishes: whole('Max dishes', 1, 5000),
  storageMb: whole('Storage (MB)', 1, 100000),
  aiImportsPerMonth: whole('AI imports per month', 0, 1000),
}

/** The five limit fields of a form, as text (the schemas coerce them). */
export function limitFields(form: FormData) {
  const text = (name: string) => {
    const value = form.get(name)
    return typeof value === 'string' ? value : ''
  }
  return {
    maxTables: text('maxTables'),
    maxStaff: text('maxStaff'),
    maxDishes: text('maxDishes'),
    storageMb: text('storageMb'),
    aiImportsPerMonth: text('aiImportsPerMonth'),
  }
}

export const limitsFormSchema = z.object({
  plan: z.enum(PLANS, { error: 'Choose a plan' }),
  ...limits,
  reason: reasonSchema,
})

export const profileFormSchema = z.object({
  name: z.string().trim().min(1, 'Restaurant name is required').max(120, 'Restaurant name is too long'),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, 'Web address is too short')
    .max(60, 'Web address is too long')
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Web address: lowercase letters or numbers, with single hyphens between words'),
  ownerName: z.string().trim().min(1, 'Owner name is required').max(80, 'Owner name is too long'),
  reason: reasonSchema,
})

export const featuresFormSchema = z.object({
  aiImportEnabled: z.boolean(),
  orderingLocked: z.boolean(),
  reason: reasonSchema,
})

export const noteFormSchema = z.object({
  body: z.string().trim().min(1, 'Write the note').max(2000, 'Notes must be 2000 characters or fewer'),
})

// Logins shaped like 8801XXXXXXXXX@… are reserved for staff accounts (reserve_staff_logins migration).
const ownerEmail = z
  .email('Enter a valid email')
  .transform((value) => value.toLowerCase())
  .refine((value) => !/^8801[3-9][0-9]{8}$/.test(value.split('@')[0]), {
    message: "This email is reserved for staff logins and can't be used",
  })

export const ownerEmailFormSchema = z.object({ email: ownerEmail, reason: reasonSchema })

const restaurantName = z.string().trim().min(1, 'Restaurant name is required').max(120, 'Restaurant name is too long')
const ownerName = z.string().trim().min(1, 'Owner name is required').max(80, 'Owner name is too long')

export const createRestaurantFormSchema = z.object({ restaurantName, ownerName, ownerEmail })

export const deleteFormSchema = z.object({
  confirmName: z.string().trim().min(1, 'Type the restaurant name to confirm'),
  reason: reasonSchema,
})

export const settingsFormSchema = z
  .object({
    signupsOpen: z.boolean(),
    bannerEnabled: z.boolean(),
    bannerTextEn: z.string().trim().max(280, 'Keep the banner under 280 characters'),
    reason: reasonSchema,
  })
  .refine((settings) => !settings.bannerEnabled || settings.bannerTextEn.length > 0, {
    message: 'Write the banner text or turn the banner off',
    path: ['bannerTextEn'],
  })

/** A checkbox in a submitted form ("on" when ticked; missing when not). */
export function checkbox(form: FormData, name: string): boolean {
  return form.get(name) === 'on'
}
