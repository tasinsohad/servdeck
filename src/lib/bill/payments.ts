export const PAYMENT_METHODS = ['cash', 'card', 'bkash', 'nagad', 'rocket', 'upay', 'bangla_qr'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

/** Methods where the customer pays digitally and the waiter records a transaction ID. */
export const TRX_METHODS: readonly PaymentMethod[] = ['bkash', 'nagad', 'rocket', 'upay', 'bangla_qr']
/** Methods with a phone number and account type (bKash, Nagad, Rocket, Upay). */
export const PHONE_ACCOUNT_METHODS: readonly PaymentMethod[] = ['bkash', 'nagad', 'rocket', 'upay']
/** Methods that can show a QR image: the phone methods and Bangla QR. */
export const QR_METHODS: readonly PaymentMethod[] = [...PHONE_ACCOUNT_METHODS, 'bangla_qr']

export const ACCOUNT_TYPES = ['personal', 'merchant', 'agent'] as const
export type AccountType = (typeof ACCOUNT_TYPES)[number]

export type MethodSetting = {
  method: PaymentMethod
  enabled: boolean
  accountNumber: string
  accountType: AccountType | null
  qrPath: string | null
}

export type MethodRow = {
  method: string
  enabled: boolean
  account_number: string
  account_type: string | null
  qr_path: string | null
}

function accountTypeOf(value: string | null): AccountType | null {
  return ACCOUNT_TYPES.find((type) => type === value) ?? null
}

/** The 7 methods in order: a saved row wins; a method with no row is off, except cash, which is on. */
export function withDefaults(rows: readonly MethodRow[]): MethodSetting[] {
  return PAYMENT_METHODS.map((method) => {
    const row = rows.find((r) => r.method === method)
    if (!row) return { method, enabled: method === 'cash', accountNumber: '', accountType: null, qrPath: null }
    return {
      method,
      enabled: row.enabled,
      accountNumber: row.account_number,
      accountType: accountTypeOf(row.account_type),
      qrPath: row.qr_path,
    }
  })
}

/** Drops the fields that do not apply to a method (the database refuses them): cash/card none, Bangla QR only a QR. */
export function normalizeMethod(setting: MethodSetting): MethodSetting {
  const phone = PHONE_ACCOUNT_METHODS.includes(setting.method)
  const qr = QR_METHODS.includes(setting.method)
  return {
    ...setting,
    accountNumber: phone ? setting.accountNumber : '',
    accountType: phone ? setting.accountType : null,
    qrPath: qr ? setting.qrPath : null,
  }
}

/** What is still unpaid, in poisha; never negative. */
export function remaining(total: number, amounts: readonly number[]): number {
  return Math.max(0, total - amounts.reduce((sum, amount) => sum + amount, 0))
}

/** Change to give back for cash received against an amount, in poisha; never negative. */
export function changeFor(received: number, amount: number): number {
  return Math.max(0, received - amount)
}
