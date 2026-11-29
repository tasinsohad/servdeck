// The bill formula. Integer poisha and basis points only, so this and public.bill_figures (SQL) round the same way.
// Order: subtotal → discount → service charge on what is left → VAT on top of that, or VAT already included.

/** n / d rounded half up, for n ≥ 0 and d > 0, without floating point. */
export function roundDiv(n: number, d: number): number {
  return Math.floor((2 * n + d) / (2 * d))
}

export type Discount = { kind: 'percent'; bp: number } | { kind: 'amount'; poisha: number }

/** Rates in basis points (5 % = 500); 0 means off. */
export type BillTerms = { vatBp: number; vatInclusive: boolean; serviceBp: number }

export type BillFigures = { subtotal: number; discount: number; service: number; vat: number; total: number }

/** Every order that wasn't rejected counts (the guest's "Total so far"). */
export function subtotalOf(orders: { status: string; total: number }[]): number {
  return orders.filter((order) => order.status !== 'rejected').reduce((sum, order) => sum + order.total, 0)
}

export function computeBill(subtotal: number, terms: BillTerms, discount: Discount | null): BillFigures {
  const off = !discount
    ? 0
    : discount.kind === 'percent'
      ? roundDiv(subtotal * discount.bp, 10000)
      : Math.min(discount.poisha, subtotal)
  const base = subtotal - off
  const service = terms.serviceBp > 0 ? roundDiv(base * terms.serviceBp, 10000) : 0
  if (terms.vatBp <= 0) return { subtotal, discount: off, service, vat: 0, total: base + service }
  if (terms.vatInclusive) {
    const total = base + service
    return { subtotal, discount: off, service, vat: roundDiv(total * terms.vatBp, 10000 + terms.vatBp), total }
  }
  const vat = roundDiv((base + service) * terms.vatBp, 10000)
  return { subtotal, discount: off, service, vat, total: base + service + vat }
}

/** A rate in basis points as text: 1000 → "10 %", 750 → "7.5 %", 5 → "0.05 %". English digits. */
export function formatRate(bp: number): string {
  const whole = Math.floor(bp / 100)
  const fraction = String(bp % 100).padStart(2, '0').replace(/0+$/, '')
  return `${whole}${fraction ? `.${fraction}` : ''} %`
}
