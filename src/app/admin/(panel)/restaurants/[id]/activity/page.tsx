import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/page-header'
import { parseId } from '@/lib/actions'
import { requireAdmin } from '@/lib/admin/auth'
import { loadActivityFeed, loadRestaurantDetail } from '@/lib/admin/load'
import type { SearchParams } from '@/lib/admin/query'
import { parseActivityQuery } from '@/lib/activity/schemas'
import { ActivityFeedView } from '@/app/admin/(panel)/activity/activity-table'
import { RestaurantTabs } from '../restaurant-tabs'

export const metadata: Metadata = { title: 'Restaurant activity' }

export default async function RestaurantActivityPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<SearchParams>
}) {
  await requireAdmin()
  const [{ id }, rawQuery] = await Promise.all([params, searchParams])
  const restaurantId = parseId(id)
  if (!restaurantId) notFound()

  const query = { ...parseActivityQuery(rawQuery), restaurant: restaurantId }
  const [detail, feed] = await Promise.all([loadRestaurantDetail(restaurantId), loadActivityFeed(query)])
  if (!detail) notFound()

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin · Restaurants · Activity"
        title={detail.name}
        description="Every recorded change, order transition, bill, payment, and staff sign-in for this restaurant."
        actions={
          <Link href="/admin/restaurants" className="btn-secondary">
            All restaurants
          </Link>
        }
      />
      <RestaurantTabs restaurantId={detail.id} active="activity" />
      <ActivityFeedView
        feed={feed}
        query={query}
        basePath={`/admin/restaurants/${detail.id}/activity`}
        showRestaurant={false}
        staffOptions={detail.staff.map((s) => ({ id: s.id, name: s.name }))}
      />
    </div>
  )
}
