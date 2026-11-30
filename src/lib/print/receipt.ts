import { localized, type Lang } from '@/lib/i18n'
import { staffDateFormat, staffText } from '@/lib/i18n/staff'
import { publicImageUrl } from '@/lib/images'
import { formatTaka } from '@/lib/money'
import { bpToPercent, type BillForPrint } from '@/lib/bill/schemas'
import { tabName } from '@/lib/orders/labels'

export type ReceiptLine =
  | { kind: 'text'; text: string; align?: 'left' | 'center' | 'right'; bold?: boolean; size?: 'normal' | 'large' }
  | { kind: 'row'; left: string; right: string; bold?: boolean }
  | { kind: 'divider' }
  | { kind: 'gap' }

export type ReceiptDoc = { lines: ReceiptLine[]; logoUrl?: string | null }

/** Receipt paper: printable dots across and characters per line (58 mm and 80 mm thermal rolls). */
export const PAPER = { 58: { dots: 384, chars: 32 }, 80: { dots: 576, chars: 48 } } as const
export type PaperWidth = keyof typeof PAPER

/** A bill (paid, or today's figures with NOT PAID) → the lines of a receipt, in the printing staff member's language. */
export function billReceipt(data: BillForPrint, lang: Lang): ReceiptDoc {
  const t = staffText(lang).bill
  const { restaurant, figures, paid } = data
  const lines: ReceiptLine[] = []
  const text = (value: string, extra: Partial<Extract<ReceiptLine, { kind: 'text' }>> = {}) =>
    lines.push({ kind: 'text', text: value, ...extra })
  const row = (left: string, right: string, bold?: boolean) =>
    lines.push(bold ? { kind: 'row', left, right, bold } : { kind: 'row', left, right })
  const divider = () => lines.push({ kind: 'divider' })

  text(restaurant.name, { align: 'center', bold: true, size: 'large' })
  for (const value of [restaurant.address, restaurant.phone]) {
    if (value?.trim()) text(value.trim(), { align: 'center' })
  }
  if (restaurant.bin?.trim()) text(t.receiptBin(restaurant.bin.trim()), { align: 'center' })
  divider()
  text(data.kind === 'takeaway' && data.parcel ? tabName(staffText(lang), data) : t.receiptTable(data.tableLabel), { bold: true })
  if (paid) text(t.receiptBillNo(paid.billNo))
  else text(t.receiptNotPaid, { align: 'center', bold: true })
  text(
    staffDateFormat(lang, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(
      new Date(paid ? paid.paidAt : data.openedAt),
    ),
  )
  if (data.staffName?.trim()) text(t.receiptServedBy(data.staffName.trim()))
  divider()

  for (const line of data.lines) {
    row(`${line.qty} × ${localized(lang, line.nameEn, line.nameBn ?? '')}`, formatTaka(line.lineTotal))
    if (line.options.length > 0) {
      text(`  ${line.options.map((option) => localized(lang, option.nameEn, option.nameBn)).join(' • ')}`)
    }
  }
  divider()

  const { terms, discountTerms } = figures
  row(t.subtotal, formatTaka(figures.subtotal))
  if (figures.discount > 0) {
    const percent = discountTerms?.kind === 'percent' ? bpToPercent(discountTerms.value) : null
    row(percent ? t.discountPercent(percent) : t.discount, `− ${formatTaka(figures.discount)}`)
    if (discountTerms?.reason) text(`  ${t.receiptReason(discountTerms.reason)}`)
  }
  if (terms.serviceBp > 0) row(t.serviceCharge(bpToPercent(terms.serviceBp)), formatTaka(figures.service))
  if (terms.vatBp > 0 && !terms.vatInclusive) row(t.vat(bpToPercent(terms.vatBp)), formatTaka(figures.vat))
  row(t.total, formatTaka(figures.total), true)
  if (terms.vatBp > 0 && terms.vatInclusive) row(t.includesVat(bpToPercent(terms.vatBp)), formatTaka(figures.vat))

  if (paid && paid.payments.length > 0) {
    divider()
    for (const payment of paid.payments) {
      const parts = [`${t.methods[payment.method]} ${formatTaka(payment.amount)}`]
      if (payment.received !== null) {
        parts.push(`${t.receiptReceived} ${formatTaka(payment.received)}`)
        parts.push(`${t.receiptChange} ${formatTaka(payment.change ?? 0)}`)
      }
      if (payment.trxId) parts.push(`${t.receiptTrx} ${payment.trxId}`)
      text(parts.join(' · '))
    }
  }
  if (restaurant.footer?.trim()) {
    divider()
    text(restaurant.footer.trim(), { align: 'center' })
  }
  lines.push({ kind: 'gap' })
  return { lines, logoUrl: restaurant.logoPath ? publicImageUrl(restaurant.logoPath) : null }
}

/** Printer on this device → Test print: a short receipt in the staff member's language (Bangla shows it can print). */
export function testReceipt(restaurantName: string, lang: Lang, now: Date): ReceiptDoc {
  const t = staffText(lang).bill
  return {
    lines: [
      { kind: 'text', text: restaurantName, align: 'center', bold: true, size: 'large' },
      { kind: 'text', text: t.testReceiptTitle, align: 'center', bold: true },
      { kind: 'divider' },
      { kind: 'text', text: t.testReceiptLine },
      { kind: 'row', left: `1 × ${t.testReceiptSample}`, right: formatTaka(25050) },
      { kind: 'row', left: t.total, right: formatTaka(25050), bold: true },
      { kind: 'divider' },
      {
        kind: 'text',
        text: staffDateFormat(lang, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(now),
        align: 'center',
      },
      { kind: 'gap' },
    ],
  }
}
