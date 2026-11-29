import { formatRate } from '@/lib/bill/compute'
import { dictionaries, type Lang } from '@/lib/i18n'
import { formatTaka } from '@/lib/money'
import type { GuestBill } from '@/lib/orders/schemas'

type Props = { bill: GuestBill | null; fallbackTotal: number; lang: Lang }

/**
 * The guest's running bill. With no VAT, service charge or discount it is the single "Total so far" line;
 * otherwise subtotal, discount, service charge, VAT and total (or "Includes VAT" when VAT is in the prices).
 * Guest side: customer dictionary only.
 */
export function BillBreakdown({ bill, fallbackTotal, lang }: Props) {
  const t = dictionaries[lang]
  const box = 'card bg-white p-4 shadow-xs tabular-nums text-ink'
  const plain = !bill || (bill.discount === 0 && bill.service === 0 && (bill.vatBp === 0 || bill.vatInclusive))
  if (plain) {
    const note = bill && bill.vatBp > 0 && bill.vatInclusive ? t.includesVat(formatTaka(bill.vat)) : null
    return (
      <div className={`${box} space-y-1`}>
        <p className="flex items-center justify-between text-[16px] font-bold">
          {t.totalSoFar}: {formatTaka(bill ? bill.total : fallbackTotal)}
        </p>
        {note && <p className="text-[12px] text-neutral-600">{note}</p>}
      </div>
    )
  }
  const row = 'flex items-center justify-between text-[14px]'
  return (
    <div className={`${box} space-y-1.5`}>
      <p className={row}>
        <span>{t.subtotal}</span>
        <span>{formatTaka(bill.subtotal)}</span>
      </p>
      {bill.discount > 0 && (
        <p className={row}>
          <span>{t.discount}</span>
          <span>−{formatTaka(bill.discount)}</span>
        </p>
      )}
      {bill.serviceBp > 0 && (
        <p className={row}>
          <span>{t.serviceCharge(formatRate(bill.serviceBp))}</span>
          <span>{formatTaka(bill.service)}</span>
        </p>
      )}
      {bill.vatBp > 0 && !bill.vatInclusive && (
        <p className={row}>
          <span>{t.vat(formatRate(bill.vatBp))}</span>
          <span>{formatTaka(bill.vat)}</span>
        </p>
      )}
      <p className="flex items-center justify-between border-t border-line pt-2 text-[16px] font-bold">
        <span>{t.total}</span>
        <span>{formatTaka(bill.total)}</span>
      </p>
      {bill.vatBp > 0 && bill.vatInclusive && (
        <p className="text-[12px] text-neutral-600">{t.includesVat(formatTaka(bill.vat))}</p>
      )}
    </div>
  )
}
