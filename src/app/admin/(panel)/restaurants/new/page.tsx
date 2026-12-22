import type { Metadata } from 'next'
import Link from 'next/link'
import { PageHeader } from '@/components/page-header'
import { requireAdmin } from '@/lib/admin/auth'
import { CreateRestaurantForm } from './create-restaurant-form'

export const metadata: Metadata = { title: 'Create restaurant' }

export default async function CreateRestaurantPage() {
  await requireAdmin(['owner'])
  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader
        eyebrow="Admin · Restaurants"
        title="Create restaurant"
        description="Makes the restaurant and its owner's login. The free trial starts today; change its plan under Subscription."
        actions={<Link href="/admin/restaurants" className="btn-secondary whitespace-nowrap">All restaurants</Link>}
      />
      <CreateRestaurantForm />
    </div>
  )
}
