import 'server-only'
import { fail } from '@/lib/actions'
import type { HelpType } from '@/lib/help/schemas'
import { createAdminClient } from '@/lib/supabase/admin'
import { pushConfig } from './config'
import {
  PUSH_AUDIENCE,
  helpCallMessage,
  orderReadyMessage,
  pendingOrderMessage,
  type PushAudience,
  type PushMessage,
} from './messages'
import { orderPushContextSchema, recipientsSchema, type OrderPushContext } from './schemas'
import { sendPush } from './send'

// Who hears about what. Call these from after() so no response waits for a push service.

export type HelpCallPush = { restaurantId: string; callId: string; tableLabel: string; type: HelpType }

async function sendToAudience(restaurantId: string, audience: PushAudience, message: PushMessage): Promise<void> {
  const { data, error } = await createAdminClient().rpc('push_recipients', {
    p_restaurant_id: restaurantId,
    p_audience: audience,
  })
  if (error) {
    fail('read push recipients', error)
    return
  }
  const recipients = recipientsSchema.safeParse(data)
  if (!recipients.success) {
    fail('parse push recipients', { message: recipients.error.message })
    return
  }
  await sendPush(recipients.data, message)
}

async function orderContext(orderId: string): Promise<OrderPushContext | null> {
  const { data, error } = await createAdminClient().rpc('order_push_context', { p_order_id: orderId })
  if (error) {
    fail('read order for push', error)
    return null
  }
  const parsed = orderPushContextSchema.safeParse(data)
  if (!parsed.success) {
    fail('parse order for push', { message: parsed.error.message })
    return null
  }
  return parsed.data
}

/** A failed push is logged, never thrown. Nothing happens when push is not configured. */
async function quietly(context: string, task: () => Promise<void>): Promise<void> {
  if (!pushConfig()) return
  try {
    await task()
  } catch (error) {
    fail(context, error instanceof Error ? error : { message: String(error) })
  }
}

export function notifyHelpCall(call: HelpCallPush): Promise<void> {
  return quietly('push help call', () => sendToAudience(call.restaurantId, PUSH_AUDIENCE.helpCall, helpCallMessage(call)))
}

export function notifyOrderReady(orderId: string): Promise<void> {
  return quietly('push order ready', async () => {
    const order = await orderContext(orderId)
    if (order?.status !== 'ready') return
    await sendToAudience(order.restaurantId, PUSH_AUDIENCE.orderReady, orderReadyMessage(order))
  })
}

export function notifyPendingOrder(orderId: string): Promise<void> {
  return quietly('push new table', async () => {
    const order = await orderContext(orderId)
    if (order?.status !== 'pending_confirm') return
    await sendToAudience(order.restaurantId, PUSH_AUDIENCE.pendingOrder, pendingOrderMessage(order))
  })
}
