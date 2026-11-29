import { describe, it, expect } from 'vitest'
import { computeBill, roundDiv, subtotalOf } from '@/lib/bill/compute'

const OFF = { vatBp: 0, vatInclusive: false, serviceBp: 0 }

describe('roundDiv', () => {
  it('rounds half up with integers only', () => {
    expect(roundDiv(5, 2)).toBe(3) // 2.5 → 3
    expect(roundDiv(7, 2)).toBe(4) // 3.5 → 4
    expect(roundDiv(1, 3)).toBe(0) // 0.333 → 0
    expect(roundDiv(2, 3)).toBe(1) // 0.667 → 1
    expect(roundDiv(0, 7)).toBe(0)
  })
})

describe('subtotalOf', () => {
  it('adds every non-rejected order', () => {
    expect(
      subtotalOf([
        { status: 'served', total: 25000 },
        { status: 'placed', total: 12000 },
        { status: 'rejected', total: 9900 },
      ]),
    ).toBe(37000)
  })
})

// Hand-worked examples. Amounts in poisha (৳ 1 = 100).
describe('computeBill', () => {
  it('A: nothing switched on → total = subtotal', () => {
    expect(computeBill(37000, OFF, null)).toEqual({ subtotal: 37000, discount: 0, service: 0, vat: 0, total: 37000 })
  })

  it('B: 10 % discount, 10 % service, 5 % VAT on top', () => {
    // ৳ 1,000.00 → discount ৳ 100 → base ৳ 900 → service ৳ 90 → VAT 5 % of ৳ 990 = ৳ 49.50 → total ৳ 1,039.50
    expect(computeBill(100000, { vatBp: 500, vatInclusive: false, serviceBp: 1000 }, { kind: 'percent', bp: 1000 })).toEqual({
      subtotal: 100000,
      discount: 10000,
      service: 9000,
      vat: 4950,
      total: 103950,
    })
  })

  it('C: VAT 15 % included, no service', () => {
    // ৳ 1,150.00 total includes VAT = 115000 × 1500 / 11500 = 15000 → ৳ 150
    expect(computeBill(115000, { vatBp: 1500, vatInclusive: true, serviceBp: 0 }, null)).toEqual({
      subtotal: 115000,
      discount: 0,
      service: 0,
      vat: 15000,
      total: 115000,
    })
  })

  it('D: rounding half up on odd poisha (7.5 % VAT on ৳ 3.33)', () => {
    // 333 × 750 / 10000 = 24.975 → 25
    expect(computeBill(333, { vatBp: 750, vatInclusive: false, serviceBp: 0 }, null)).toEqual({
      subtotal: 333,
      discount: 0,
      service: 0,
      vat: 25,
      total: 358,
    })
  })

  it('E: a ৳ discount never exceeds the subtotal', () => {
    expect(computeBill(5000, OFF, { kind: 'amount', poisha: 8000 })).toEqual({
      subtotal: 5000,
      discount: 5000,
      service: 0,
      vat: 0,
      total: 0,
    })
  })

  it('F: ৳ 50 discount with 10 % service and 7.5 % VAT included', () => {
    // ৳ 450 − ৳ 50 = ৳ 400 → service ৳ 40 → total ৳ 440; VAT included = 44000 × 750 / 10750 = 3069.77 → 3070
    expect(
      computeBill(45000, { vatBp: 750, vatInclusive: true, serviceBp: 1000 }, { kind: 'amount', poisha: 5000 }),
    ).toEqual({ subtotal: 45000, discount: 5000, service: 4000, vat: 3070, total: 44000 })
  })

  it('G: 100 % discount leaves nothing to charge', () => {
    expect(computeBill(12345, { vatBp: 500, vatInclusive: false, serviceBp: 1000 }, { kind: 'percent', bp: 10000 }).total).toBe(0)
  })
})
