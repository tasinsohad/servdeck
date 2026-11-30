import { checkAdmin } from '@/lib/admin/auth'
import { csvFilename, toCsv } from '@/lib/admin/csv'
import { PLAN_LABEL, STATUS_LABEL } from '@/lib/admin/format'
import { loadRestaurants } from '@/lib/admin/load'
import { EXPORT_LIMIT, parseRestaurantQuery } from '@/lib/admin/query'
import { formatIsoDay, subscriptionPhaseBadge } from '@/lib/admin/subscription-format'
import { takaAmount } from '@/lib/money'

/** The restaurant list as CSV: same search, filters and sort, first 5000 rows. Admins only; others get a 404. */
export async function GET(request: Request): Promise<Response> {
  const gate = await checkAdmin()
  if (!gate.ok) return new Response('Not found', { status: 404 })
  const query = parseRestaurantQuery(Object.fromEntries(new URL(request.url).searchParams))
  const list = await loadRestaurants({ ...query, page: 1 }, EXPORT_LIMIT)
  const csv = toCsv(
    [
      'Restaurant',
      'Web address',
      'Owner',
      'Owner email',
      'Status',
      'Plan',
      'Subscription state',
      'Ends on',
      'Signed up',
      'Tables',
      'Staff',
      'Orders (7 days)',
      'Revenue 30 days (BDT)',
      'Last activity',
    ],
    list.rows.map((row) => [
      row.name,
      row.slug,
      row.ownerName,
      row.ownerEmail,
      STATUS_LABEL[row.status],
      PLAN_LABEL[row.plan],
      subscriptionPhaseBadge(row.phase, row.kind),
      row.endsOn ? formatIsoDay(row.endsOn) : '',
      row.createdAt,
      row.tables,
      row.staff,
      row.orders7d,
      takaAmount(row.revenue30d),
      row.lastActivityAt,
    ]),
  )
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${csvFilename('restaurants')}"`,
      'Cache-Control': 'no-store',
    },
  })
}
