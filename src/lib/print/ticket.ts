import { localized, type Lang } from '@/lib/i18n'
import { staffDateFormat, staffText } from '@/lib/i18n/staff'
import { parcelOf } from '@/lib/orders/labels'
import { formatOrderNo, type Ticket } from '@/lib/orders/status'
import type { ReceiptDoc, ReceiptLine } from './receipt'

/**
 * A kitchen prep ticket: table or parcel header (with *** TAKEAWAY *** banner), order and round number, time,
 * who placed it, and each dish with sizes, extras and note. No prices, VAT or restaurant logo.
 * Dish and option names prefer Bangla when non-empty and the station language is Bangla.
 */
export function kitchenTicket(ticket: Ticket, lang: Lang): ReceiptDoc {
  const staffT = staffText(lang)
  const t = staffT.tickets
  const parcel = parcelOf(ticket)
  const lines: ReceiptLine[] = []
  const text = (value: string, extra: Partial<Extract<ReceiptLine, { kind: 'text' }>> = {}) =>
    lines.push({ kind: 'text', text: value, ...extra })
  const divider = () => lines.push({ kind: 'divider' })

  if (parcel) {
    text(t.ticketBanner, { align: 'center', bold: true })
    text(t.ticketParcel(parcel.no), { align: 'center', bold: true, size: 'large' })
    text(parcel.customerName, { align: 'center', bold: true })
  } else {
    text(t.ticketTable(ticket.tableLabel), { align: 'center', bold: true, size: 'large' })
  }
  divider()
  text(`${t.ticketOrder(formatOrderNo(ticket.orderNo))} · ${staffT.common.round(ticket.roundNo)}`, { bold: true })
  text(staffDateFormat(lang, { hour: '2-digit', minute: '2-digit' }).format(new Date(ticket.placedAt)))
  text(ticket.placedByName ? t.ticketBy(ticket.placedByName) : t.ticketByGuest)
  divider()

  for (const item of ticket.items) {
    text(`${item.qty} × ${localized(lang, item.nameEn, item.nameBn ?? '')}`, { bold: true, size: 'large' })
    if (item.options.length > 0) {
      text(`  ${item.options.map((option) => localized(lang, option.nameEn, option.nameBn)).join(' • ')}`)
    }
    if (item.note.trim()) {
      text(`  ${t.ticketNote(item.note.trim())}`, { bold: true })
    }
  }
  lines.push({ kind: 'gap' })
  return { lines }
}
