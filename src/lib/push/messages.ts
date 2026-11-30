import type { HelpType } from '@/lib/help/schemas'
import type { Lang } from '@/lib/i18n'
import { staffText } from '@/lib/i18n/staff'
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

export function helpCallMessage(lang: Lang, call: { callId: string; tableLabel: string; type: HelpType }): PushMessage {
  const t = staffText(lang)
  return {
    title: t.push.helpTitle(call.tableLabel, t.common.helpTypes[call.type]),
    body: t.push.helpBody,
    tag: `help-${call.callId}`,
    url: LIVE,
  }
}

export function escalationMessage(
  lang: Lang,
  call: { callId: string; tableLabel: string; type: HelpType; escalationCount: number },
): PushMessage {
  const t = staffText(lang)
  return {
    title: t.push.escalationTitle(call.tableLabel),
    body: t.push.escalationBody(t.common.helpTypes[call.type], call.escalationCount * ESCALATION_MINUTES),
    tag: `help-${call.callId}`,
    url: LIVE,
  }
}

export function orderReadyMessage(
  lang: Lang,
  order: { orderId: string; tableLabel: string; roundNo: number; orderNo: number; parcelNo?: number | null },
): PushMessage {
  const t = staffText(lang)
  return {
    title: order.parcelNo ? t.push.parcelReadyTitle(order.parcelNo) : t.push.readyTitle(order.tableLabel),
    body: t.push.readyBody(formatOrderNo(order.orderNo), order.roundNo),
    tag: `order-${order.orderId}`,
    url: LIVE,
  }
}

export function pendingOrderMessage(
  lang: Lang,
  order: { orderId: string; tableLabel: string; roundNo: number; orderNo: number; parcelNo?: number | null },
): PushMessage {
  const t = staffText(lang)
  return {
    title: order.parcelNo ? t.push.parcelPendingTitle(order.parcelNo) : t.push.pendingTitle(order.tableLabel),
    body: t.push.pendingBody(formatOrderNo(order.orderNo), order.roundNo),
    tag: `order-${order.orderId}`,
    url: LIVE,
  }
}
