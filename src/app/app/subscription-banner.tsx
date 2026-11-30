import Link from 'next/link'
import { AlertIcon, InfoIcon } from '@/components/icons'
import type { StaffRole, SubscriptionKind } from '@/lib/auth/staff'
import type { Lang } from '@/lib/i18n'
import { staffText } from '@/lib/i18n/staff'
import { formatSubscriptionDay } from '@/lib/subscription/schemas'
import { daysBetween, dhakaToday, pausesOn, subscriptionPhase } from '@/lib/subscription/state'

/**
 * Subscription expiry / grace / pause notice for staff screens:
 * - ending soon: yellow banner to managers only
 * - grace / paused: red banner to every staff member
 */
export function SubscriptionBanner({
  lang,
  role,
  endsOn,
  kind,
}: {
  lang: Lang
  role: StaffRole
  endsOn: string | null
  kind: SubscriptionKind | null
}) {
  if (!endsOn) return null
  const today = dhakaToday()
  const phase = subscriptionPhase(endsOn, today)
  const isManager = role === 'manager'

  if (phase === 'active' || phase === 'none') return null
  if (phase === 'ending_soon' && !isManager) return null

  const t = staffText(lang)
  const urgent = phase === 'grace' || phase === 'paused'
  const message =
    phase === 'ending_soon'
      ? t.subscription.endingSoonBanner(formatSubscriptionDay(lang, endsOn), daysBetween(today, endsOn), kind === 'trial')
      : phase === 'grace'
        ? t.subscription.graceBanner(formatSubscriptionDay(lang, pausesOn(endsOn)), isManager)
        : t.subscription.pausedBanner(isManager)

  return (
    <div
      role={urgent ? 'alert' : 'note'}
      aria-label={t.subscription.bannerLabel}
      data-testid="subscription-banner"
      data-phase={phase}
      className={`mb-6 flex flex-wrap items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm print:hidden ${
        urgent
          ? 'border-red-200 bg-red-50 text-red-900'
          : 'border-amber-200 bg-amber-50 text-amber-900'
      }`}
    >
      <div className="flex items-start gap-2">
        {urgent ? (
          <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
        ) : (
          <InfoIcon className="mt-0.5 h-4 w-4 shrink-0" />
        )}
        <p className="font-medium">{message}</p>
      </div>
      {isManager && (
        <Link href="/app/settings/subscription" className="shrink-0 font-semibold underline">
          {t.subscription.viewSubscription}
        </Link>
      )}
    </div>
  )
}
