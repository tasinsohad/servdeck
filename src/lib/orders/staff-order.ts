import { z } from 'zod'
import type { LineProblem } from './build'

export const CUSTOMER_NAME_MESSAGE = "Enter the customer's name (up to 60 characters)"
export const CUSTOMER_PHONE_MESSAGE = 'Enter a phone number of 6 to 20 digits, or leave it empty'
export const PICKUP_TIME_MESSAGE = 'Enter a pickup time like 18:30, or leave it empty'
export const STAFF_ORDER_PAUSED = 'Ordering is paused right now.'
export const STAFF_ORDER_LINES = "Some dishes can't be ordered. Remove them and try again."

/** New takeaway: the customer's name (1–60 characters), and optionally a phone number and a pickup time today. */
export const parcelCustomerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, CUSTOMER_NAME_MESSAGE)
    .refine((name) => Array.from(name).length <= 60, CUSTOMER_NAME_MESSAGE),
  phone: z
    .string()
    .trim()
    .refine((phone) => phone === '' || /^[0-9+ -]{6,20}$/.test(phone), CUSTOMER_PHONE_MESSAGE),
  pickupTime: z
    .string()
    .trim()
    .refine((time) => time === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(time), PICKUP_TIME_MESSAGE),
})
export type ParcelCustomer = z.infer<typeof parcelCustomerSchema>

/** Where a staff order goes: a table (its open tab or a new one), an open tab, or a new takeaway. */
export const staffOrderTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('table'), tableId: z.uuid() }),
  z.object({ kind: z.literal('tab'), sessionId: z.uuid() }),
  z.object({ kind: z.literal('takeaway'), customer: parcelCustomerSchema }),
])
export type StaffOrderTarget = z.infer<typeof staffOrderTargetSchema>

export type StaffOrderResult =
  | { ok: true; orderId: string; orderNo: number }
  | { ok: false; error: string; problems?: LineProblem[] }

type TargetArgs = {
  p_table_id?: string
  p_session_id?: string
  p_customer_name?: string
  p_customer_phone?: string
  p_pickup_time?: string
}

/** place_staff_order()'s target arguments (empty optional fields are left out: the database stores null). */
export function targetArgs(target: StaffOrderTarget): TargetArgs {
  switch (target.kind) {
    case 'table':
      return { p_table_id: target.tableId.toLowerCase() }
    case 'tab':
      return { p_session_id: target.sessionId.toLowerCase() }
    case 'takeaway':
      return {
        p_customer_name: target.customer.name,
        ...(target.customer.phone ? { p_customer_phone: target.customer.phone } : {}),
        ...(target.customer.pickupTime ? { p_pickup_time: target.customer.pickupTime } : {}),
      }
  }
}
