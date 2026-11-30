import type { Plan } from '@/lib/admin/schemas'
import type { SubscriptionKind, SubscriptionPaymentMethod } from '@/lib/subscription/plans'
import type { SubscriptionPhase } from '@/lib/subscription/state'

export const subscription = {
  bannerLabel: 'Subscription notice',
  viewSubscription: 'View renewal details',
  endingSoonBanner: (date: string, daysLeft: number, isTrial: boolean) =>
    `${isTrial ? 'Your Servdeck trial' : 'Your Servdeck subscription'} ends on ${date} (${daysLeft === 0 ? 'today' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}).`,
  graceBanner: (pauseDate: string, isManager: boolean) =>
    isManager
      ? `Your Servdeck subscription has ended. Customer ordering will pause on ${pauseDate} unless renewed.`
      : `Your restaurant's Servdeck subscription has ended. Ordering pauses on ${pauseDate} — ask your manager to renew.`,
  pausedBanner: (isManager: boolean): string =>
    isManager
      ? 'Ordering is paused because your Servdeck subscription ended. Renew to resume taking orders.'
      : "Ordering is paused because the restaurant's Servdeck subscription ended. Ask your manager to renew.",
  settingsCardTitle: 'Subscription',
  settingsCardHint: 'Your plan, billing periods, payments and how to renew.',
  viewPlan: 'View subscription & billing',
  eyebrow: 'Settings · Subscription',
  title: 'Subscription',
  description: 'Your current Servdeck plan, subscription periods, payments and renewal details.',
  backToSettings: 'Back to settings',
  currentPlan: 'Current plan',
  state: 'State',
  endsOn: 'Ends on',
  noPeriod: 'No active period',
  renewTitle: 'How to renew',
  renewHint: 'Contact Servdeck to extend or renew your plan. Changes take effect as soon as confirmed.',
  phone: 'Call',
  whatsapp: 'WhatsApp',
  bkash: 'bKash',
  noContact: 'Contact your Servdeck representative to renew.',
  periodsTitle: 'Subscription periods',
  noPeriods: 'No subscription periods recorded.',
  colPeriod: 'Period',
  colPlan: 'Plan',
  colKind: 'Kind',
  colMonthly: 'Monthly price',
  paymentsTitle: 'Payments',
  noPayments: 'No payments recorded yet.',
  colDate: 'Date',
  colMethod: 'Method',
  colReference: 'Reference',
  colAmount: 'Amount',
  readOnlyNote: 'Plans and payments are updated by Servdeck after payment is confirmed.',
  plans: {
    trial: 'Trial',
    starter: 'Starter',
    standard: 'Standard',
    pro: 'Pro',
    custom: 'Custom',
    free: 'Free',
  } satisfies Record<Plan, string>,
  kinds: {
    trial: 'Trial',
    paid: 'Paid',
    complimentary: 'Complimentary',
  } satisfies Record<SubscriptionKind, string>,
  phases: {
    active: 'Active',
    ending_soon: 'Ending soon',
    grace: 'Grace period',
    paused: 'Paused',
    none: 'No period',
  } satisfies Record<SubscriptionPhase, string>,
  methods: {
    cash: 'Cash',
    bkash: 'bKash',
    nagad: 'Nagad',
    rocket: 'Rocket',
    bank_transfer: 'Bank transfer',
    card: 'Card',
    other: 'Other',
  } satisfies Record<SubscriptionPaymentMethod, string>,
}
