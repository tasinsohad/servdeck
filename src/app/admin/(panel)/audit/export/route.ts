import { checkAdmin } from '@/lib/admin/auth'
import { csvFilename, toCsv } from '@/lib/admin/csv'
import { auditActionLabel, auditValueForRole } from '@/lib/admin/format'
import { loadAuditEntries } from '@/lib/admin/load'
import { EXPORT_LIMIT, parseAuditQuery } from '@/lib/admin/query'

/**
 * The filtered audit log as CSV (newest first, first 5000 entries). Admins only; others get a 404. Owner-only fields
 * (the AI key's last 4) are hidden from support admins, as on the page.
 */
export async function GET(request: Request): Promise<Response> {
  const gate = await checkAdmin()
  if (!gate.ok) return new Response('Not found', { status: 404 })
  const query = parseAuditQuery(Object.fromEntries(new URL(request.url).searchParams))
  const log = await loadAuditEntries({ ...query, page: 1 }, EXPORT_LIMIT)
  const csv = toCsv(
    ['Time (UTC)', 'Admin', 'Admin role', 'Action', 'Restaurant', 'Restaurant ID', 'Target', 'Reason', 'Before', 'After', 'IP'],
    log.rows.map((entry) => [
      entry.createdAt,
      entry.adminEmail,
      entry.adminRole,
      auditActionLabel(entry.action),
      entry.restaurantName,
      entry.restaurantId,
      entry.targetLabel,
      entry.reason,
      entry.before === null ? '' : JSON.stringify(auditValueForRole(entry.before, gate.admin.role)),
      entry.after === null ? '' : JSON.stringify(auditValueForRole(entry.after, gate.admin.role)),
      entry.ip,
    ]),
  )
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${csvFilename('audit-log')}"`,
      'Cache-Control': 'no-store',
    },
  })
}
