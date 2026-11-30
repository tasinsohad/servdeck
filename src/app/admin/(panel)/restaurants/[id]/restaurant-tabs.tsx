import Link from 'next/link'

const TABS = [
  { key: 'overview', label: 'Overview', suffix: '' },
  { key: 'subscription', label: 'Subscription', suffix: '/subscription' },
  { key: 'stats', label: 'Stats', suffix: '/stats' },
  { key: 'activity', label: 'Activity', suffix: '/activity' },
  { key: 'usage', label: 'Usage', suffix: '/usage' },
  { key: 'people', label: 'People', suffix: '/people' },
] as const

export type RestaurantTabKey = (typeof TABS)[number]['key']

export function RestaurantTabs({ restaurantId, active }: { restaurantId: string; active: RestaurantTabKey }) {
  return (
    <nav aria-label="Restaurant sections" className="border-b border-line">
      <ul className="flex flex-wrap gap-2">
        {TABS.map((tab) => {
          const isCurrent = tab.key === active
          return (
            <li key={tab.key}>
              <Link
                href={`/admin/restaurants/${restaurantId}${tab.suffix}`}
                aria-current={isCurrent ? 'page' : undefined}
                className={`inline-block border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
                  isCurrent
                    ? 'border-brand text-ink'
                    : 'border-transparent text-neutral-600 hover:border-line hover:text-ink'
                }`}
              >
                {tab.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
