import { formatTaka } from '@/lib/money'
import { staffOrderError } from '@/lib/orders/errors'

/** A failed RPC as Supabase reports it (PostgrestError): the code word in message, a value in details. */
type DbError = { code?: string; message: string; details?: string | null }

export const MANAGER_ONLY_DISCOUNT = 'Only a manager can give a discount'

// get_bill_preview, set_bill_discount and pay_bill raise these (see 20261203000100_bill.sql).
const BILL_ERRORS: Record<string, string> = {
  payment_method_off: 'That payment method is turned off',
  discount_too_large: 'The discount is larger than the bill',
  invalid_discount: 'Enter a discount and a reason',
  invalid_payment: 'Check the payments and try again',
}

export function paymentsDontMatchMessage(total: number): string {
  return `Payments must add up to ${formatTaka(total)}`
}

export function alreadyPaidMessage(billNo: string): string {
  return `Already paid as bill #${billNo}`
}

export function trxUsedMessage(billNo: string): string {
  return `This transaction ID was used on bill #${billNo}`
}

/** A whole number from an error's detail, or null. */
function detailNumber(error: DbError): string | null {
  const detail = error.details?.trim() ?? ''
  return /^\d{1,15}$/.test(detail) ? detail : null
}

/** A bill RPC error → a message for the screen (the staff RPCs' shared words included). Null for anything unexpected. */
export function billError(error: DbError): string | null {
  const value = detailNumber(error)
  switch (error.message) {
    case 'payments_dont_match':
      return value ? paymentsDontMatchMessage(Number(value)) : BILL_ERRORS.invalid_payment
    case 'already_paid':
      return value ? alreadyPaidMessage(value) : staffOrderError({ message: 'tab_not_open' })
    case 'trx_used':
      return value ? trxUsedMessage(value) : BILL_ERRORS.invalid_payment
  }
  if (Object.hasOwn(BILL_ERRORS, error.message)) return BILL_ERRORS[error.message]
  return staffOrderError(error)
}
