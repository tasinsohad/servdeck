import { z } from 'zod'
import { customerCallSchema } from '@/lib/help/schemas'

// The order JSON of public.order_json() / get_tab_by_qr() / get_open_tabs(), and staff form input.
// Money is integer poisha; timestamps are ISO strings from Postgres (microseconds included).

export const ORDER_STATUSES = ['pending_confirm', 'placed', 'accepted', 'ready', 'served', 'rejected'] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]

export const TAB_KINDS = ['table', 'takeaway'] as const
export type TabKind = (typeof TAB_KINDS)[number]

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
  // Staff screens only (get_open_tabs): who placed the round (null: the guest) and when a kitchen station printed it.
  placedByName: z.string().nullish(),
  ticketPrintedAt: timestamp.nullish(),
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

export const visitLockSchema = z.object({
  reason: z.enum(['settled', 'closed', 'idle']),
  closedAt: timestamp.nullish(),
  lockedAt: timestamp.nullish(),
})

export type VisitLock = z.infer<typeof visitLockSchema>

export const tabSnapshotSchema = z.object({
  now: timestamp,
  tab: customerTabSchema.nullable(),
  bill: guestBillSchema.nullable().optional(),
  lock: visitLockSchema.nullable().optional(),
})

/** A takeaway tab's parcel (get_open_tabs). billNo: paid already (a parcel can be paid before it is handed over). */
export const parcelSchema = z.object({
  no: z.number().int().positive(),
  customerName: z.string(),
  customerPhone: z.string().nullable(),
  pickupAt: timestamp.nullable(),
  handedOverAt: timestamp.nullable(),
  fromCounter: z.boolean(),
  billNo: z.number().int().positive().nullable(),
})

export const openTabSchema = z.object({
  id: z.string(),
  // Missing on a tab read before part 3: a table.
  kind: z.enum(TAB_KINDS).optional(),
  /** A table's label, or "P7" for parcel #7. */
  tableLabel: z.string(),
  openedAt: timestamp,
  orderingLocked: z.boolean().optional(),
  lockedAt: timestamp.nullable().optional(),
  maxGuestVisits: z.number().int().min(0).optional(),
  parcel: parcelSchema.nullish(),
  orders: z.array(tabOrderSchema),
})

export const placedOrderSchema = z.object({
  orderId: z.string(),
  orderNo: z.number().int().positive(),
  status: z.enum(ORDER_STATUSES),
  duplicate: z.boolean(),
})

/** place_staff_order(): the order and the tab it went on. */
export const staffPlacedOrderSchema = z.object({
  orderId: z.string(),
  orderNo: z.number().int().positive(),
  status: z.enum(ORDER_STATUSES),
  sessionId: z.string(),
  duplicate: z.boolean(),
})

/** place_takeaway_order(): the order, plus the guest's parcel number and the status page's token. */
export const takeawayPlacedSchema = placedOrderSchema.extend({
  parcelNo: z.number().int().positive(),
  token: z.string(),
})

export type OptionSnapshot = z.infer<typeof optionSnapshotSchema>
export type OrderLine = z.infer<typeof orderLineSchema>
export type TabOrder = z.infer<typeof tabOrderSchema>
export type Parcel = z.infer<typeof parcelSchema>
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
