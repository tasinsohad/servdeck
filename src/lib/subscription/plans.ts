// Plans, period kinds and payment methods of Servdeck subscriptions (enums in 20261205000100/000110).

export const SUBSCRIPTION_KINDS = ['trial', 'paid', 'complimentary'] as const
export type SubscriptionKind = (typeof SUBSCRIPTION_KINDS)[number]

/** Plans with a preset in Admin → Settings → Plans. 'free' exists only on old rows. */
export const PRESET_PLANS = ['trial', 'starter', 'standard', 'pro', 'custom'] as const
export type PresetPlan = (typeof PRESET_PLANS)[number]

export const ASSIGNABLE_PLANS = ['starter', 'standard', 'pro', 'custom'] as const
export type AssignablePlan = (typeof ASSIGNABLE_PLANS)[number]

export const ASSIGN_KINDS = ['paid', 'complimentary'] as const
export type AssignKind = (typeof ASSIGN_KINDS)[number]

export const PLAN_LENGTHS = [1, 3, 6, 12] as const

export const SUBSCRIPTION_PAYMENT_METHODS = ['cash', 'bkash', 'nagad', 'rocket', 'bank_transfer', 'card', 'other'] as const
export type SubscriptionPaymentMethod = (typeof SUBSCRIPTION_PAYMENT_METHODS)[number]

/** ৳ 1,000,000 a month, in poisha: the most a plan or a payment can be. */
export const MAX_SUBSCRIPTION_PRICE = 100_000_000
export const MAX_TRIAL_DAYS = 90

export function paymentAmountFor(monthlyPrice: number | null, months: number): number | null {
  return monthlyPrice === null ? null : monthlyPrice * months
}

/** What the Assign plan form starts with: the preset's monthly price and a payment for the whole length. */
export function assignDefaults(
  presets: { plan: PresetPlan; monthlyPrice: number | null }[],
  plan: AssignablePlan,
  months: number,
): { monthlyPrice: number | null; paymentAmount: number | null } {
  const monthlyPrice = presets.find((preset) => preset.plan === plan)?.monthlyPrice ?? null
  return { monthlyPrice, paymentAmount: paymentAmountFor(monthlyPrice, months) }
}
