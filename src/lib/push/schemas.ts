import { z } from 'zod'
import { helpTypeSchema } from '@/lib/help/schemas'
import { ORDER_STATUSES } from '@/lib/orders/schemas'

// JSON from push_recipients(), order_push_context(), take_escalations(), and the browser's PushSubscription.

export const pushRecipientSchema = z.object({
  id: z.string(),
  endpoint: z.string(),
  p256dh: z.string(),
  auth: z.string(),
  // The recipient's screen language (push_recipients, 20261202000100_staff_language.sql).
  lang: z.enum(['en', 'bn']).catch('en').default('en'),
})
export const recipientsSchema = z.array(pushRecipientSchema)

export const orderPushContextSchema = z
  .object({
    orderId: z.string(),
    restaurantId: z.string(),
    orderNo: z.number().int().positive(),
    roundNo: z.number().int().min(1),
    status: z.enum(ORDER_STATUSES),
    tableLabel: z.string(),
    parcelNo: z.number().int().positive().nullish(),
  })
  .nullable()

export const escalationSchema = z.object({
  callId: z.string(),
  restaurantId: z.string(),
  tableLabel: z.string(),
  type: helpTypeSchema,
  escalationCount: z.number().int().min(1),
  createdAt: z.string(),
  recipients: recipientsSchema,
})
export const escalationsSchema = z.array(escalationSchema)

export const MAX_ENDPOINT_LENGTH = 1000

/** PushSubscription.toJSON() from the browser (untrusted). Matches the checks in save_push_subscription(). */
export const browserSubscriptionSchema = z.object({
  endpoint: z
    .string()
    .max(MAX_ENDPOINT_LENGTH)
    .regex(/^https:\/\/\S+$/),
  keys: z.object({
    p256dh: z.string().min(1).max(200),
    auth: z.string().min(1).max(100),
  }),
})

export type PushRecipient = z.infer<typeof pushRecipientSchema>
export type OrderPushContext = NonNullable<z.infer<typeof orderPushContextSchema>>
export type Escalation = z.infer<typeof escalationSchema>
export type BrowserSubscription = z.infer<typeof browserSubscriptionSchema>
