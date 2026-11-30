import type { Metadata } from 'next'
import { PageHeader } from '@/components/page-header'
import { requireAdmin } from '@/lib/admin/auth'
import { loadActivityFeed } from '@/lib/admin/load'
import type { SearchParams } from '@/lib/admin/query'
import { parseActivityQuery } from '@/lib/activity/schemas'
import { ActivityFeedView } from './activity-table'

export const metadata: Metadata = { title: 'Activity' }

export default async function GlobalActivityPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireAdmin()
  const query = parseActivityQuery(await searchParams)
  const feed = await loadActivityFeed(query)

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin · Activity"
        title="Platform activity"
        description="Operational actions across every restaurant: orders, kitchen updates, bills, payments, menu, staff, and sign-ins."
      />
      <ActivityFeedView feed={feed} query={query} basePath="/admin/activity" showRestaurant />
    </div>
  )
}
