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

export const optionGroupSchema = z
  .object({
    nameEn: required('Group name', 60),
    nameBn: optional('Bangla group name', 60),
    minSelect: choices('Minimum choices must be 0–20', 0),
    maxSelect: choices('Maximum choices must be 1–20', 1),
  })
  .refine((group) => group.minSelect <= group.maxSelect, {
    message: "Minimum choices can't be more than maximum",
    path: ['minSelect'],
  })

export const optionSchema = z.object({
  nameEn: required('Option name', 60),
  nameBn: optional('Bangla option name', 60),
  priceDelta: taka('Enter an extra price like 0, 20 or 20.50'),
})
