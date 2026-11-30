import { z } from 'zod'
import type { CustomerMenu } from './types'

const id = z.string().min(1)
const poisha = z.number().int().min(0)

const menuOptionSchema = z.object({ id, nameEn: z.string(), nameBn: z.string(), priceDelta: poisha })

const menuGroupSchema = z.object({
  id,
  nameEn: z.string(),
  nameBn: z.string(),
  minSelect: z.number().int().min(0),
  maxSelect: z.number().int().min(1),
  options: z.array(menuOptionSchema),
})

const menuItemSchema = z.object({
  id,
  nameEn: z.string(),
  nameBn: z.string(),
  descriptionEn: z.string(),
  descriptionBn: z.string(),
  price: poisha,
  photoPath: z.string().nullable(),
  available: z.boolean(),
  groups: z.array(menuGroupSchema),
})

const menuCategorySchema = z.object({ id, nameEn: z.string(), nameBn: z.string(), items: z.array(menuItemSchema) })

/** The menu JSON of get_menu_by_qr(), get_menu_by_counter_qr() and get_staff_menu(). Prices are computed from it, so it is parsed, never cast. */
export const customerMenuSchema = z.object({
  table: z.object({ id, label: z.string() }).nullable(),
  restaurant: z.object({
    id,
    name: z.string(),
    logoPath: z.string().nullable(),
    orderingPaused: z.boolean(),
    // Added by migration 20261201000100; absent from an older database.
    defaultWaitMinutes: z.number().int().positive().optional(),
  }),
  categories: z.array(menuCategorySchema),
}) satisfies z.ZodType<CustomerMenu>

/** The menu, or null when the code has none (unknown or disabled table, suspended restaurant). Throws on a malformed menu. */
export function parseCustomerMenu(data: unknown): CustomerMenu | null {
  if (data === null || data === undefined) return null
  return customerMenuSchema.parse(data)
}
