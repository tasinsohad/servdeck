import { z } from 'zod'
import { parseTaka } from '@/lib/money'

export const MAX_CHOICES = 20

export const CATEGORY_FIELDS = ['nameEn', 'nameBn'] as const
export const DISH_FIELDS = ['categoryId', 'nameEn', 'nameBn', 'descriptionEn', 'descriptionBn', 'price'] as const
export const GROUP_FIELDS = ['nameEn', 'nameBn', 'minSelect', 'maxSelect'] as const
export const OPTION_FIELDS = ['nameEn', 'nameBn', 'priceDelta'] as const

const required = (label: string, max: number) =>
  z.string().trim().min(1, `${label} is required`).max(max, `${label} is too long`)
const optional = (label: string, max: number) => z.string().trim().max(max, `${label} is too long`)

/** A taka amount typed into a form → poisha. */
const taka = (message: string) =>
  z.string().transform((value, ctx) => {
    const poisha = parseTaka(value)
    if (poisha === null) {
      ctx.addIssue({ code: 'custom', message })
      return z.NEVER
    }
    return poisha
  })

const choices = (message: string, min: number) =>
  z.coerce.number().int(message).min(min, message).max(MAX_CHOICES, message)

export const categorySchema = z.object({
  nameEn: required('English name', 60),
  nameBn: optional('Bangla name', 60),
})

export const dishSchema = z.object({
  categoryId: z.uuid('Pick a category'),
  nameEn: required('English name', 80),
  nameBn: optional('Bangla name', 80),
  descriptionEn: optional('English description', 300),
  descriptionBn: optional('Bangla description', 300),
  price: taka('Enter a price like 250 or 250.50'),
})

const groupShape = {
  nameEn: required('Group name', 60),
  nameBn: optional('Bangla group name', 60),
  minSelect: choices('Minimum choices must be 0–20', 0),
  maxSelect: choices('Maximum choices must be 1–20', 1),
}
const MIN_LE_MAX = { message: "Minimum choices can't be more than maximum", path: ['minSelect'] }

export const optionGroupSchema = z
  .object(groupShape)
  .refine((group) => group.minSelect <= group.maxSelect, MIN_LE_MAX)

export const optionSchema = z.object({
  nameEn: required('Option name', 60),
  nameBn: optional('Bangla option name', 60),
  priceDelta: taka('Enter an extra price like 0, 20 or 20.50'),
})

/** Most option groups on a dish, and most options in a group (the dish page has no cap; the database repeats these). */
export const MAX_GROUPS = 10
export const MAX_OPTIONS = 30

/** A group as the Add dish builder submits it: the group's own fields plus its options. */
const newOptionGroupSchema = z
  .object({
    ...groupShape,
    options: z
      .array(optionSchema)
      .min(1, 'Add at least one option')
      .max(MAX_OPTIONS, `Add at most ${MAX_OPTIONS} options`),
  })
  .refine((group) => group.minSelect <= group.maxSelect, MIN_LE_MAX)
  .superRefine((group, ctx) => {
    if (group.options.length < group.minSelect) {
      ctx.addIssue({
        code: 'custom',
        path: ['options'],
        message: `Add at least ${group.minSelect} options, or make the group optional`,
      })
    }
  })

export const newOptionGroupsSchema = z
  .array(newOptionGroupSchema)
  .max(MAX_GROUPS, `Add at most ${MAX_GROUPS} option groups`)

export type NewOptionGroup = z.infer<typeof newOptionGroupSchema>
export type GroupsResult = { ok: true; groups: NewOptionGroup[] } | { ok: false; error: string }

/** The builder's hidden `groups` field (JSON text) → validated groups, or one message naming the group and option at fault. */
export function parseGroupsField(raw: string): GroupsResult {
  if (raw.trim() === '') return { ok: true, groups: [] }
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return { ok: false, error: 'The sizes and extras could not be read. Reload the page and try again' }
  }
  const parsed = newOptionGroupsSchema.safeParse(json)
  if (parsed.success) return { ok: true, groups: parsed.data }
  const issue = parsed.error.issues[0]
  const [group, key, option] = issue.path
  if (typeof group !== 'number') return { ok: false, error: issue.message }
  const where =
    key === 'options' && typeof option === 'number'
      ? `Option group ${group + 1}, option ${option + 1}`
      : `Option group ${group + 1}`
  return { ok: false, error: `${where}: ${issue.message}` }
}
