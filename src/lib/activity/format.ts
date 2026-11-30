import { formatTaka } from '@/lib/money'
import type { ActivityRow } from './schemas'

export const ACTIVITY_ACTION_LABEL: Record<string, string> = {
  'order.place': 'Order placed',
  'order.confirm': 'Order confirmed',
  'order.accept': 'Order accepted',
  'order.ready': 'Order marked ready',
  'order.served': 'Order served',
  'order.reject': 'Order rejected',
  'ticket.print': 'Kitchen ticket printed',
  'bill.pay': 'Bill paid',
  'bill.payment': 'Payment recorded',
  'bill.discount': 'Discount changed',
  'table.close_unpaid': 'Table closed unpaid',
  'parcel.hand_over': 'Parcel handed over',
  'help_call.create': 'Help call sent',
  'help_call.receive': 'Help call received',
  'help_call.done': 'Help call done',
  'menu.dish.create': 'Dish added',
  'menu.dish.update': 'Dish updated',
  'menu.dish.delete': 'Dish removed',
  'menu.dish.sold_out': 'Dish marked sold out',
  'menu.dish.in_stock': 'Dish back in stock',
  'menu.category.create': 'Category added',
  'menu.category.update': 'Category renamed',
  'menu.category.delete': 'Category removed',
  'table.create': 'Table added',
  'table.rename': 'Table renamed',
  'table.enable': 'Table enabled',
  'table.disable': 'Table disabled',
  'table.new_qr': 'Table QR replaced',
  'staff.invite': 'Staff added',
  'staff.deactivate': 'Staff deactivated',
  'staff.reactivate': 'Staff reactivated',
  'staff.role_change': 'Staff role changed',
  'settings.update': 'Settings updated',
  'auth.login': 'Signed in',
  'auth.logout': 'Signed out',
  'export.restaurants': 'Restaurants CSV exported',
}

export const ACTIVITY_ACTION_PREFIXES = [
  { value: 'order.', label: 'Orders (all)' },
  { value: 'bill.', label: 'Bills & discounts' },
  { value: 'help_call.', label: 'Help calls' },
  { value: 'menu.', label: 'Menu changes' },
  { value: 'table.', label: 'Tables & QR codes' },
  { value: 'staff.', label: 'Staff changes' },
  { value: 'settings.', label: 'Settings' },
  { value: 'auth.', label: 'Sign-ins & sign-outs' },
] as const

export function activityActionLabel(action: string): string {
  return ACTIVITY_ACTION_LABEL[action] ?? action
}

export function activityActorLabel(row: Pick<ActivityRow, 'actor' | 'staffName' | 'staffRole'>): string {
  if (row.staffName) {
    return row.staffRole ? `${row.staffName} (${row.staffRole})` : row.staffName
  }
  if (row.actor === 'guest') return 'Guest'
  if (row.actor === 'admin') return row.staffRole ? `Admin (${row.staffRole})` : 'Admin'
  if (row.actor === 'system') return 'System'
  return row.actor
}

export function describeActivityDetails(details: Record<string, unknown>): string {
  const parts: string[] = []
  if (typeof details.total === 'number') parts.push(`Total ${formatTaka(details.total)}`)
  if (typeof details.amount === 'number' && typeof details.method === 'string') {
    parts.push(`${details.method}: ${formatTaka(details.amount)}`)
  }
  if (typeof details.etaMinutes === 'number') parts.push(`ETA ${details.etaMinutes} min`)
  if (typeof details.reason === 'string' && details.reason.trim()) parts.push(`Reason: ${details.reason}`)
  if (details.before && details.after && typeof details.before === 'object' && typeof details.after === 'object') {
    parts.push(`${JSON.stringify(details.before)} → ${JSON.stringify(details.after)}`)
  }
  if (typeof details.deviceId === 'string') parts.push(`Station ${details.deviceId}`)
  return parts.join(' · ') || '—'
}
