import { z } from 'zod'

// Help calls as call_help() / get_tab_by_qr() (customers) and get_active_help_calls() (staff) return them.
// Timestamps are ISO strings from Postgres.

export const HELP_TYPES = ['waiter', 'bill', 'water'] as const
export type HelpType = (typeof HELP_TYPES)[number]

export const HELP_STATUSES = ['open', 'claimed', 'done', 'cancelled'] as const
export type HelpStatus = (typeof HELP_STATUSES)[number]

/** How staff screens and push notifications name each request (staff UI is English). */
export const STAFF_HELP_LABEL: Record<HelpType, string> = {
  waiter: 'Needs a waiter',
  bill: 'Wants the bill',
  water: 'Wants water',
}

export const helpTypeSchema = z.enum(HELP_TYPES)

const timestamp = z.string()

export const customerCallSchema = z.object({
  id: z.string(),
  type: helpTypeSchema,
  status: z.enum(HELP_STATUSES),
  createdAt: timestamp,
  claimedAt: timestamp.nullable(),
  doneAt: timestamp.nullable(),
})

export const helpCallResultSchema = z.object({
  call: customerCallSchema,
  duplicate: z.boolean(),
  restaurantId: z.string(),
  tableLabel: z.string(),
})

export const staffCallSchema = z.object({
  id: z.string(),
  tableLabel: z.string(),
  type: helpTypeSchema,
  status: z.enum(HELP_STATUSES),
  createdAt: timestamp,
  claimedAt: timestamp.nullable(),
  claimedBy: z.string().nullable(),
  claimedByName: z.string().nullable(),
  escalatedAt: timestamp.nullable(),
  escalationCount: z.number().int().min(0),
})

export type CustomerCall = z.infer<typeof customerCallSchema>
export type HelpCallResult = z.infer<typeof helpCallResultSchema>
export type StaffCall = z.infer<typeof staffCallSchema>

/** get_active_help_calls() → calls. Throws on malformed JSON. */
export function parseStaffCalls(data: unknown): StaffCall[] {
  return z.array(staffCallSchema).parse(data)
}
