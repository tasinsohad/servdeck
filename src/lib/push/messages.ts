import { STAFF_HELP_LABEL, type HelpType } from '@/lib/help/schemas'
import { formatOrderNo } from '@/lib/orders/status'

/** What public/sw.js shows. A later message with the same tag replaces the earlier notification. */
export type PushMessage = { title: string; body: string; tag: string; url: string }

/**
 * floor   — waiters on shift, or every manager when no waiter is on shift (push_recipients decides).
 * waiters — waiters on shift only.
 */
export type PushAudience = 'floor' | 'waiters'

export const PUSH_AUDIENCE = {
  helpCall: 'floor',
  escalation: 'floor',
  orderReady: 'waiters',
  pendingOrder: 'waiters',
} as const satisfies Record<string, PushAudience>

const LIVE = '/app/live'

/** Escalations happen every 2 minutes, so the n-th one means the call has waited about 2n minutes. */
const ESCALATION_MINUTES = 2

export function helpCallMessage(call: { callId: string; tableLabel: string; type: HelpType }): PushMessage {
  return {
    title: `Table ${call.tableLabel}: ${STAFF_HELP_LABEL[call.type]}`,
    body: 'Tap to open the calls list.',
    tag: `help-${call.callId}`,
    url: LIVE,
  }
}

export function escalationMessage(call: {
  callId: string
  tableLabel: string
  type: HelpType
  escalationCount: number
}): PushMessage {
  return {
    title: `Still waiting: Table ${call.tableLabel}`,
    body: `${STAFF_HELP_LABEL[call.type]} · nobody has taken it for ${call.escalationCount * ESCALATION_MINUTES} min`,
    tag: `help-${call.callId}`,
    url: LIVE,
  }
}

export function orderReadyMessage(order: { orderId: string; tableLabel: string; roundNo: number; orderNo: number }): PushMessage {
  return {
    title: `Ready: Table ${order.tableLabel}`,
    body: `Order ${formatOrderNo(order.orderNo)} · Round ${order.roundNo} is ready to serve.`,
    tag: `order-${order.orderId}`,
    url: LIVE,
  }
}

export function pendingOrderMessage(order: { orderId: string; tableLabel: string; roundNo: number; orderNo: number }): PushMessage {
  return {
    title: `New table: ${order.tableLabel}`,
    body: `Order ${formatOrderNo(order.orderNo)} · Round ${order.roundNo} is waiting for your confirmation.`,
    tag: `order-${order.orderId}`,
    url: LIVE,
  }
}
