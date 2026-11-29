import { z } from 'zod'
import { customerCallSchema } from '@/lib/help/schemas'

// The order JSON of public.order_json() / get_tab_by_qr() / get_open_tabs(), and staff form input.
// Money is integer poisha; timestamps are ISO strings from Postgres (microseconds included).

export const ORDER_STATUSES = ['pending_confirm', 'placed', 'accepted', 'ready', 'served', 'rejected'] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]

const poisha = z.number().int().min(0)
const timestamp = z.string()

export const optionSnapshotSchema = z.object({
  id: z.string(),
  nameEn: z.string(),
  nameBn: z.string(),
  priceDelta: poisha,
})

export const orderLineSchema = z.object({
  nameEn: z.string(),
  nameBn: z.string(),
  unitPrice: poisha,
  qty: z.number().int().min(1),
  lineTotal: poisha,
  note: z.string(),
  options: z.array(optionSnapshotSchema),
})

export const tabOrderSchema = z.object({
  id: z.string(),
  orderNo: z.number().int().positive(),
  roundNo: z.number().int().min(1),
  status: z.enum(ORDER_STATUSES),
  total: poisha,
  placedAt: timestamp,
  acceptedAt: timestamp.nullable(),
  etaMinutes: z.number().int().nullable(),
  readyAt: timestamp.nullable(),
  servedAt: timestamp.nullable(),
  rejectReason: z.string().nullable(),
  items: z.array(orderLineSchema),
})

export const customerTabSchema = z.object({
  id: z.string(),
  openedAt: timestamp,
  orders: z.array(tabOrderSchema),
  // Open and claimed help calls, plus calls done in the last 2 minutes (get_tab_by_qr). Missing = none.
  calls: z.array(customerCallSchema).default([]),
})

/** The running bill from get_bill_by_qr(): integer poisha and basis points. */
export const guestBillSchema = z.object({
  subtotal: z.number().int(),
  discount: z.number().int(),
  service: z.number().int(),
  vat: z.number().int(),
  total: z.number().int(),
  vatBp: z.number().int(),
  vatInclusive: z.boolean(),
  serviceBp: z.number().int(),
})

export const tabSnapshotSchema = z.object({
  now: timestamp,
  tab: customerTabSchema.nullable(),
  bill: guestBillSchema.nullable().optional(),
})

export const openTabSchema = z.object({
  id: z.string(),
  tableLabel: z.string(),
  openedAt: timestamp,
  orders: z.array(tabOrderSchema),
})

export const placedOrderSchema = z.object({
  orderId: z.string(),
  orderNo: z.number().int().positive(),
  status: z.enum(ORDER_STATUSES),
  duplicate: z.boolean(),
})

export type OptionSnapshot = z.infer<typeof optionSnapshotSchema>
export type OrderLine = z.infer<typeof orderLineSchema>
export type TabOrder = z.infer<typeof tabOrderSchema>
export type CustomerTab = z.infer<typeof customerTabSchema>
export type GuestBill = z.infer<typeof guestBillSchema>
export type TabSnapshot = z.infer<typeof tabSnapshotSchema>
export type OpenTab = z.infer<typeof openTabSchema>

/** get_tab_by_qr() → the snapshot, or null for an unknown/disabled code. Throws on malformed JSON. */
export function parseTabSnapshot(data: unknown): TabSnapshot | null {
  if (data === null || data === undefined) return null
  return tabSnapshotSchema.parse(data)
}

/** get_open_tabs() → open tabs. Throws on malformed JSON. */
export function parseOpenTabs(data: unknown): OpenTab[] {
  return z.array(openTabSchema).parse(data)
}

export const WAIT_MESSAGE = 'Wait time must be 1–180 whole minutes'

/** The kitchen's ETA field (a form value) → whole minutes. */
export const etaSchema = z.coerce.number().int(WAIT_MESSAGE).min(1, WAIT_MESSAGE).max(180, WAIT_MESSAGE)

export const MAX_REASON = 140

/** A reject reason: trimmed, 1–140 characters counted in code points (Postgres char_length). */
export const rejectReasonSchema = z
  .string()
  .trim()
  .min(1, 'Enter a reason')
  .refine((reason) => Array.from(reason).length <= MAX_REASON, `Keep the reason to ${MAX_REASON} characters`)
