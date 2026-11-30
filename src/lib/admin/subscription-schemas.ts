import { z } from 'zod'
import { PRESET_PLANS, SUBSCRIPTION_KINDS, SUBSCRIPTION_PAYMENT_METHODS } from '@/lib/subscription/plans'
import { SUBSCRIPTION_PHASES } from '@/lib/subscription/state'
import { PLANS, RESTAURANT_STATUSES } from './schemas'

const count = z.number().int().nonnegative()
const optText = z.string().nullable()

export const planPresetSchema = z.object({
  plan: z.enum(PRESET_PLANS),
  monthlyPrice: z.number().int().positive().nullable(),
  maxTables: count,
  maxStaff: count,
  maxDishes: count,
  storageMb: count,
  aiImportsPerMonth: count,
  qrBrandingRemovable: z.boolean(),
  updatedAt: z.string(),
})
export type PlanPreset = z.infer<typeof planPresetSchema>

export const adminPlansSchema = z.object({
  presets: z.array(planPresetSchema),
  trialDays: z.number().int().min(1).max(90),
  renewPhone: z.string(),
  renewWhatsapp: z.string(),
  renewBkash: z.string(),
})
export type AdminPlans = z.infer<typeof adminPlansSchema>

export const subscriptionPeriodSchema = z.object({
  id: z.string(),
  kind: z.enum(SUBSCRIPTION_KINDS),
  plan: z.enum(PLANS),
  startsOn: z.string(),
  endsOn: z.string(),
  monthlyPrice: z.number().int().positive().nullable(),
  note: optText,
  createdAt: z.string(),
  createdBy: optText,
  paid: count,
})
export type SubscriptionPeriod = z.infer<typeof subscriptionPeriodSchema>

export const subscriptionPaymentSchema = z.object({
  id: z.string(),
  periodId: z.string(),
  amount: z.number().int().positive(),
  method: z.enum(SUBSCRIPTION_PAYMENT_METHODS),
  reference: optText,
  paidOn: z.string(),
  note: optText,
  recordedBy: optText,
  createdAt: z.string(),
})
export type SubscriptionPayment = z.infer<typeof subscriptionPaymentSchema>

export const restaurantSubscriptionSchema = z.object({
  restaurantId: z.string(),
  name: z.string(),
  status: z.enum(RESTAURANT_STATUSES),
  plan: z.enum(PLANS),
  kind: z.enum(SUBSCRIPTION_KINDS).nullable(),
  endsOn: optText,
  today: z.string(),
  phase: z.enum(SUBSCRIPTION_PHASES),
  qrBrandingRemovable: z.boolean(),
  limits: z.object({
    maxTables: count,
    maxStaff: count,
    maxDishes: count,
    storageMb: count,
    aiImportsPerMonth: count,
  }),
  periods: z.array(subscriptionPeriodSchema),
  payments: z.array(subscriptionPaymentSchema),
})
export type RestaurantSubscription = z.infer<typeof restaurantSubscriptionSchema>

export const appUseSchema = z.object({
  daysActive: count,
  helpCalls: count,
  avgReceiveSeconds: count.nullable(),
  aiImports: count,
  activeStaff: count,
  lastOrderAt: optText,
  staffSignIns: count.optional().default(0),
  guestVisits: count.optional().default(0),
  guestOrders: count.optional().default(0),
  prints: count.optional().default(0),
  printFailures: count.optional().default(0),
  errors: count.optional().default(0),
  lastActivityAt: optText.optional().default(null),
})
export type AppUse = z.infer<typeof appUseSchema>

const kindTotalsSchema = z.object({ revenue: count, bills: count })

export const restaurantStatsSchema = z.object({
  restaurantId: z.string(),
  name: z.string(),
  from: z.string(),
  to: z.string(),
  sales: z.object({
    revenue: count,
    bills: count,
    averageBill: count,
    orders: count,
    itemsSold: count,
    discounts: count,
    serviceCharge: count,
    vat: count,
    unpaidClosed: count,
    byKind: z.object({ table: kindTotalsSchema, takeaway: kindTotalsSchema }),
    byMethod: z.array(z.object({ method: z.string(), amount: count, payments: count })),
  }),
  daily: z.array(z.object({ day: z.string(), revenue: count, bills: count, orders: count })),
  monthly: z.array(z.object({ month: z.string(), revenue: count, bills: count, orders: count })),
  use: appUseSchema,
})
export type RestaurantStats = z.infer<typeof restaurantStatsSchema>

export const compareRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(RESTAURANT_STATUSES),
  plan: z.enum(PLANS),
  kind: z.enum(SUBSCRIPTION_KINDS).nullable(),
  endsOn: optText,
  phase: z.enum(SUBSCRIPTION_PHASES),
  revenue: count,
  bills: count,
  orders: count,
  activeDays: count,
  lastActivityAt: z.string(),
  quiet: z.boolean(),
})
export type CompareRow = z.infer<typeof compareRowSchema>

export const compareListSchema = z.array(compareRowSchema)
