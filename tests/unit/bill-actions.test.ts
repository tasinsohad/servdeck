import { describe, it, expect, vi, beforeEach } from 'vitest'

type DbError = { code?: string; message: string; details?: string }

const state = vi.hoisted(() => ({
  role: 'waiter' as 'waiter' | 'manager' | 'kitchen',
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  rpcResult: {} as Record<string, { data: unknown; error: DbError | null }>,
  revalidated: [] as string[],
}))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path)
  },
  revalidateTag: () => {},
}))
vi.mock('next/server', () => ({ after: () => {} }))
vi.mock('@/lib/push/notify', () => ({ notifyOrderReady: async () => {} }))
vi.mock('@/lib/auth/staff', () => ({
  requireStaff: async () => ({
    staffId: 's1',
    restaurantId: '0b0b0b0b-0000-4000-8000-000000000001',
    role: state.role,
    lang: 'en',
  }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      return state.rpcResult[fn] ?? { data: null, error: null }
    },
  }),
}))

import { loadBill, loadReceipt, payBill, setDiscount } from '@/app/app/bills/actions'
import { closeWalkout } from '@/app/app/orders/actions'
import { parseDiscountValue, parsePaymentAmount, parsePercent } from '@/lib/bill/schemas'
import { computeBill } from '@/lib/bill/compute'

const TAB = '7c0b2a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'
const REQUEST = '0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'

const PREVIEW = {
  subtotal: 37000,
  discount: 3700,
  service: 0,
  vat: 0,
  total: 33300,
  terms: { vatBp: 0, vatInclusive: false, serviceBp: 0 },
  discountTerms: { kind: 'percent', value: 1000, reason: 'Regular guest' },
  payable: true,
  methods: [
    { method: 'cash', enabled: true, accountNumber: '', accountType: null, qrPath: null },
    { method: 'bkash', enabled: true, accountNumber: '01711000000', accountType: 'merchant', qrPath: null },
  ],
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

beforeEach(() => {
  state.role = 'waiter'
  state.rpc = []
  state.rpcResult = {}
  state.revalidated = []
})

describe('payBill', () => {
  it('passes the request id and the payments array through unchanged', async () => {
    state.rpcResult.pay_bill = { data: { billId: 'b1', billNo: 12, total: 37000 }, error: null }
    const payments = [
      { method: 'cash' as const, amount: 20000, received: 50000 },
      { method: 'bkash' as const, amount: 17000, trxId: 'TRX123' },
    ]
    const result = await payBill(TAB, { requestId: REQUEST, payments })
    expect(result).toEqual({ ok: true, billNo: 12, total: 37000 })
    expect(state.rpc).toEqual([{ fn: 'pay_bill', args: { p_session_id: TAB, p_request_id: REQUEST, p_payments: payments } }])
    expect(state.revalidated).toContain('/app/live')
  })

  it('sends a ৳ 0 bill (100 % discount) with no payments', async () => {
    state.rpcResult.pay_bill = { data: { billId: 'b1', billNo: 3, total: 0 }, error: null }
    expect(await payBill(TAB, { requestId: REQUEST, payments: [] })).toEqual({ ok: true, billNo: 3, total: 0 })
    expect(state.rpc[0].args.p_payments).toEqual([])
  })

  it('drops an empty transaction ID', async () => {
    state.rpcResult.pay_bill = { data: { billId: 'b1', billNo: 1, total: 100 }, error: null }
    await payBill(TAB, { requestId: REQUEST, payments: [{ method: 'bkash', amount: 100, trxId: '  ' }] })
    expect(state.rpc[0].args.p_payments).toEqual([{ method: 'bkash', amount: 100 }])
  })

  it.each([
    [{ message: 'tab_has_active_orders' }, 'Serve or reject every order before closing the table.'],
    [{ message: 'payments_dont_match', details: '37000' }, 'Payments must add up to ৳ 370'],
    [{ message: 'payments_dont_match', details: '37050' }, 'Payments must add up to ৳ 370.50'],
    [{ message: 'trx_used', details: '3' }, 'This transaction ID was used on bill #3'],
    [{ message: 'payment_method_off' }, 'That payment method is turned off'],
    [{ message: 'discount_too_large' }, 'The discount is larger than the bill'],
    [{ message: 'invalid_discount' }, 'Enter a discount and a reason'],
    [{ message: 'invalid_payment' }, 'Check the payments and try again'],
    [{ message: 'tab_not_open' }, 'This table is already closed.'],
    [{ message: 'tab_nothing_to_pay' }, 'Nothing to pay at this table. Use "Close without payment".'],
    [{ code: '42501', message: 'not_allowed' }, "Your role can't do that."],
    [{ code: 'XX000', message: 'boom' }, 'Something went wrong. Please try again.'],
  ])('maps %o to its message', async (error, message) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    state.rpcResult.pay_bill = { data: null, error }
    expect(await payBill(TAB, { requestId: REQUEST, payments: [{ method: 'cash', amount: 37000 }] })).toEqual({
      ok: false,
      error: message,
    })
  })

  it('flags already_paid (someone else closed the tab first) so the panel does not reload the bill', async () => {
    state.rpcResult.pay_bill = { data: null, error: { message: 'already_paid', details: '12' } }
    expect(await payBill(TAB, { requestId: REQUEST, payments: [{ method: 'cash', amount: 37000 }] })).toEqual({
      ok: false,
      error: 'Already paid as bill #12',
      alreadyPaid: true,
    })
  })

  it.each([
    ['no input', undefined],
    ['an empty object', {}],
    ['no request id', { payments: [{ method: 'cash', amount: 100 }] }],
    ['a request id that is not a uuid', { requestId: 'abc', payments: [{ method: 'cash', amount: 100 }] }],
    ['no payments array', { requestId: REQUEST }],
    ['an unknown method', { requestId: REQUEST, payments: [{ method: 'cheque', amount: 100 }] }],
    ['a zero amount', { requestId: REQUEST, payments: [{ method: 'cash', amount: 0 }] }],
    ['a fractional amount', { requestId: REQUEST, payments: [{ method: 'cash', amount: 10.5 }] }],
    ['an amount as text', { requestId: REQUEST, payments: [{ method: 'cash', amount: '100' }] }],
    ['a transaction ID on cash', { requestId: REQUEST, payments: [{ method: 'cash', amount: 100, trxId: 'TRX123' }] }],
    ['a malformed transaction ID', { requestId: REQUEST, payments: [{ method: 'bkash', amount: 100, trxId: 'a b' }] }],
    ['cash received on card', { requestId: REQUEST, payments: [{ method: 'card', amount: 100, received: 200 }] }],
    ['less cash received than the amount', { requestId: REQUEST, payments: [{ method: 'cash', amount: 100, received: 50 }] }],
    ['11 payments', { requestId: REQUEST, payments: Array.from({ length: 11 }, () => ({ method: 'cash', amount: 1 })) }],
  ])('refuses %s without calling the RPC', async (_name, input) => {
    const result = await payBill(TAB, input as never)
    expect(result.ok).toBe(false)
    expect(state.rpc).toEqual([])
  })

  it('refuses a malformed tab id without calling the RPC', async () => {
    const result = await payBill('not-a-tab', { requestId: REQUEST, payments: [{ method: 'cash', amount: 100 }] })
    expect(result).toEqual({ ok: false, error: 'Table not found. It may already be closed.' })
    expect(state.rpc).toEqual([])
  })
})

describe('setDiscount', () => {
  it("is for managers only: a waiter gets the message and the RPC isn't called", async () => {
    const result = await setDiscount(TAB, {}, form({ kind: 'percent', value: '10', reason: 'Regular guest' }))
    expect(result.error).toBe('Only a manager can give a discount')
    expect(state.rpc).toEqual([])
  })

  it('sends a percent as basis points ("10" → 1000) and returns the new preview', async () => {
    state.role = 'manager'
    state.rpcResult.set_bill_discount = { data: PREVIEW, error: null }
    const result = await setDiscount(TAB, {}, form({ kind: 'percent', value: '10', reason: '  Regular guest ' }))
    expect(state.rpc).toEqual([
      { fn: 'set_bill_discount', args: { p_session_id: TAB, p_kind: 'percent', p_value: 1000, p_reason: 'Regular guest' } },
    ])
    expect(result.error).toBeUndefined()
    expect(result.preview).toEqual(PREVIEW)
  })

  it('sends taka as poisha ("50" → 5000)', async () => {
    state.role = 'manager'
    state.rpcResult.set_bill_discount = { data: PREVIEW, error: null }
    await setDiscount(TAB, {}, form({ kind: 'amount', value: '50', reason: 'Late food' }))
    expect(state.rpc[0].args).toMatchObject({ p_kind: 'amount', p_value: 5000 })
  })

  it('removes the discount', async () => {
    state.role = 'manager'
    state.rpcResult.set_bill_discount = { data: { ...PREVIEW, discount: 0, discountTerms: null }, error: null }
    const result = await setDiscount(TAB, {}, form({ kind: 'none' }))
    expect(state.rpc[0].args).toEqual({ p_session_id: TAB, p_kind: null, p_value: null, p_reason: null })
    expect(result.preview?.discountTerms).toBeNull()
  })

  it.each([
    [{ kind: 'percent', value: '0', reason: 'Regular guest' }, 'Enter a discount like 10 or 12.5 (up to 100 %)'],
    [{ kind: 'percent', value: '101', reason: 'Regular guest' }, 'Enter a discount like 10 or 12.5 (up to 100 %)'],
    [{ kind: 'amount', value: 'abc', reason: 'Regular guest' }, 'Enter a discount amount like 50 or 50.50'],
    [{ kind: 'percent', value: '10', reason: 'ok' }, 'Enter a reason of 3 to 140 characters'],
    [{ kind: 'percent', value: '10', reason: 'x'.repeat(141) }, 'Enter a reason of 3 to 140 characters'],
  ])('refuses %o without calling the RPC', async (fields, message) => {
    state.role = 'manager'
    const result = await setDiscount(TAB, {}, form(fields))
    expect(result.error).toBe(message)
    expect(result.values).toMatchObject(fields)
    expect(state.rpc).toEqual([])
  })

  it('maps a refusal from the database', async () => {
    state.role = 'manager'
    state.rpcResult.set_bill_discount = { data: null, error: { message: 'discount_too_large' } }
    const result = await setDiscount(TAB, {}, form({ kind: 'amount', value: '5000', reason: 'Owner friend' }))
    expect(result.error).toBe('The discount is larger than the bill')
  })
})

describe('loadBill', () => {
  it('returns the parsed preview', async () => {
    state.rpcResult.get_bill_preview = { data: PREVIEW, error: null }
    expect(await loadBill(TAB)).toEqual({ ok: true, preview: PREVIEW })
    expect(state.rpc).toEqual([{ fn: 'get_bill_preview', args: { p_session_id: TAB } }])
  })

  it('refuses a malformed tab id without calling the RPC', async () => {
    expect(await loadBill('x')).toEqual({ ok: false, error: 'Table not found. It may already be closed.' })
    expect(state.rpc).toEqual([])
  })

  it('reports an unreadable preview as a generic error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    state.rpcResult.get_bill_preview = { data: { total: 'lots' }, error: null }
    expect(await loadBill(TAB)).toEqual({ ok: false, error: 'Something went wrong. Please try again.' })
  })
})

describe('loadReceipt', () => {
  const PRINT = {
    restaurant: { name: 'Cafe Dhaka', logoPath: null, address: null, phone: null, bin: null, footer: null },
    tableLabel: 'T4',
    staffName: 'Rafi',
    openedAt: '2026-11-29T08:00:00Z',
    paid: { billNo: 12, paidAt: '2026-11-29T09:30:00Z', payments: [] },
    figures: {
      subtotal: 25000,
      discount: 0,
      service: 0,
      vat: 0,
      total: 25000,
      terms: { vatBp: 0, vatInclusive: false, serviceBp: 0 },
      discountTerms: null,
    },
    lines: [{ qty: 1, nameEn: 'Tea', nameBn: null, options: [], lineTotal: 25000 }],
  }

  it('returns the receipt in the staff member\'s language', async () => {
    state.rpcResult.get_bill_for_print = { data: PRINT, error: null }
    const result = await loadReceipt(TAB)
    expect(state.rpc).toEqual([{ fn: 'get_bill_for_print', args: { p_session_id: TAB } }])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.doc.lines[0]).toEqual({ kind: 'text', text: 'Cafe Dhaka', align: 'center', bold: true, size: 'large' })
    expect(result.doc.lines).toContainEqual({ kind: 'text', text: 'Bill #12' })
  })

  it('refuses a malformed tab id without calling the RPC', async () => {
    expect(await loadReceipt('x')).toEqual({ ok: false, error: 'Table not found. It may already be closed.' })
    expect(state.rpc).toEqual([])
  })

  it('reports an unreadable receipt as a generic error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    state.rpcResult.get_bill_for_print = { data: { tableLabel: 4 }, error: null }
    expect(await loadReceipt(TAB)).toEqual({ ok: false, error: 'Something went wrong. Please try again.' })
  })
})

describe('the panel\'s typing helpers', () => {
  it('reads a percent discount up to 100 % while rates stay capped at 30 %', () => {
    expect(parsePercent('100', 10000)).toBe(10000)
    expect(parsePercent('12.5', 10000)).toBe(1250)
    expect(parsePercent('100.01', 10000)).toBeNull()
    expect(parsePercent('100')).toBeNull()
  })
  it('reads payment amounts above the dish price cap, never zero', () => {
    expect(parsePaymentAmount('1000000')).toBe(100000000)
    expect(parsePaymentAmount('৳ 370.50')).toBe(37050)
    expect(parsePaymentAmount('0')).toBeNull()
    expect(parsePaymentAmount('')).toBeNull()
  })
  it('previews a typed discount with the terms the preview carries (VAT off counts as 0 bp)', () => {
    const draft = parseDiscountValue('percent', '10')
    expect(draft).toEqual({ kind: 'percent', bp: 1000 })
    expect(computeBill(PREVIEW.subtotal, PREVIEW.terms, draft)).toEqual({ subtotal: 37000, discount: 3700, service: 0, vat: 0, total: 33300 })
    expect(parseDiscountValue('amount', '50')).toEqual({ kind: 'amount', poisha: 5000 })
    expect(parseDiscountValue('amount', 'x')).toBeNull()
  })
})

describe('closeWalkout', () => {
  it("is for managers only: a waiter gets the message and the RPC isn't called", async () => {
    const result = await closeWalkout(TAB, {}, form({ reason: 'Guests left' }))
    expect(result.error).toBe('Only a manager can close a table that has orders without payment')
    expect(state.rpc).toEqual([])
  })
  it('needs a reason of 3 to 140 characters', async () => {
    state.role = 'manager'
    const result = await closeWalkout(TAB, {}, form({ reason: ' ab ' }))
    expect(result).toMatchObject({ error: 'Enter a reason of 3 to 140 characters', values: { reason: ' ab ' } })
    expect(state.rpc).toEqual([])
  })
  it('sends the trimmed reason and maps refusals', async () => {
    state.role = 'manager'
    expect(await closeWalkout(TAB, {}, form({ reason: '  Guests left  ' }))).toEqual({})
    expect(state.rpc).toEqual([{ fn: 'close_session_walkout', args: { p_session_id: TAB, p_reason: 'Guests left' } }])
    state.rpcResult.close_session_walkout = { data: null, error: { message: 'tab_has_active_orders' } }
    expect((await closeWalkout(TAB, {}, form({ reason: 'Guests left' }))).error).toBe(
      'Serve or reject every order before closing the table.',
    )
  })
})
