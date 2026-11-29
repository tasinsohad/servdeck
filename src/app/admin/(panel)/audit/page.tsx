import type { Metadata } from 'next'
import Link from 'next/link'
import { DownloadIcon, ScrollTextIcon, SearchIcon } from '@/components/icons'
import { EmptyState, PageHeader } from '@/components/page-header'
import { Field, Select } from '@/components/field'
import { requireAdmin } from '@/lib/admin/auth'
import { AUDIT_ACTION_LABEL, auditActionLabel, auditValueForRole, describeChange, formatDhaka } from '@/lib/admin/format'
import { loadAdmins, loadAuditEntries } from '@/lib/admin/load'
import { ADMIN_ROLE_LABEL } from '@/lib/admin/permissions'
import { AUDIT_PAGE_SIZE, auditQueryString, pageCount, parseAuditQuery, type SearchParams } from '@/lib/admin/query'

export const metadata: Metadata = { title: 'Audit log' }

const COLUMNS = ['When', 'Admin', 'Action', 'Restaurant', 'Target', 'Reason', 'Change', 'IP']

export default async function AuditPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const admin = await requireAdmin()
  const query = parseAuditQuery(await searchParams)
  const [log, admins] = await Promise.all([loadAuditEntries(query), loadAdmins()])
  const pages = pageCount(log.total, AUDIT_PAGE_SIZE)
  const here = (changes: Parameters<typeof auditQueryString>[1]) => `/admin/audit${auditQueryString(query, changes)}`

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin · Audit log"
        title="Audit log"
        description="Every admin action and failed admin login. Entries can't be edited or deleted."
        actions={
          <a href={`/admin/audit/export${auditQueryString(query, { page: 1 })}`} className="btn-secondary">
            <DownloadIcon />
            Download CSV
          </a>
        }
      />

      <form
        method="get"
        role="search"
        aria-label="Filter the audit log"
        className="card grid gap-3 p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto] lg:items-end"
      >
        {query.restaurant && <input type="hidden" name="restaurant" value={query.restaurant} />}
        <Select
          label="Admin"
          name="admin"
          defaultValue={query.admin ?? ''}
          options={[{ value: '', label: 'All admins' }, ...admins.map((a) => ({ value: a.userId, label: a.email ?? a.userId }))]}
        />
        <Select
          label="Action"
          name="action"
          defaultValue={query.action ?? ''}
          options={[{ value: '', label: 'All actions' }, ...Object.entries(AUDIT_ACTION_LABEL).map(([value, label]) => ({ value, label }))]}
        />
        <Field label="From" name="from" type="date" defaultValue={query.from ?? ''} />
        <Field label="To" name="to" type="date" defaultValue={query.to ?? ''} />
        <button className="btn">
          <SearchIcon />
          Apply
        </button>
      </form>

      {query.restaurant && (
        <p className="rounded-lg border border-line bg-white px-4 py-3 text-sm text-neutral-600">
          Showing one restaurant.{' '}
          <Link href={here({ restaurant: null, page: 1 })} className="font-medium text-brand hover:underline">
            Show every restaurant
          </Link>
        </p>
      )}

      <div className="card overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
        <table className="w-full min-w-[1080px] text-sm">
          <caption className="sr-only">
            Audit log, page {query.page} of {pages}
          </caption>
          <thead className="bg-mist text-left text-xs font-semibold uppercase tracking-wide text-neutral-600">
            <tr>
              {COLUMNS.map((column) => (
                <th key={column} scope="col" className="px-4 py-3">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {log.rows.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length}>
                  <EmptyState icon={<ScrollTextIcon className="h-5 w-5" />}>No entries match.</EmptyState>
                </td>
              </tr>
            ) : (
              log.rows.map((entry) => (
                <tr key={entry.id} className="align-top transition-colors hover:bg-mist/60">
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs tabular-nums text-neutral-700">{formatDhaka(entry.createdAt)}</td>
                  <td className="px-4 py-3">
                    {entry.adminEmail ?? '—'}
                    {entry.adminRole && <p className="text-xs text-neutral-600">{ADMIN_ROLE_LABEL[entry.adminRole]}</p>}
                  </td>
                  <td className="px-4 py-3 font-medium text-ink">{auditActionLabel(entry.action)}</td>
                  <td className="px-4 py-3">
                    {entry.restaurantId ? (
                      <Link href={`/admin/audit?restaurant=${entry.restaurantId}`} className="hover:underline">
                        {entry.restaurantName ?? 'Restaurant'}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-4 py-3">{entry.targetLabel ?? '—'}</td>
                  <td className="px-4 py-3">{entry.reason ?? '—'}</td>
                  <td className="px-4 py-3 text-xs text-neutral-600">
                    {describeChange(auditValueForRole(entry.before, admin.role), auditValueForRole(entry.after, admin.role)) ||
                      '—'}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs tabular-nums text-neutral-600">{entry.ip ?? '—'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        </div>
      <nav aria-label="Pages" className="flex items-center justify-between gap-3 border-t border-line bg-mist/50 px-4 py-3 text-sm">
        {query.page > 1 ? <Link href={here({ page: query.page - 1 })} className="btn-secondary">Previous page</Link> : <span />}
        <span className="tabular-nums text-neutral-600">
          Page {Math.min(query.page, pages)} of {pages}
        </span>
        {query.page < pages ? <Link href={here({ page: query.page + 1 })} className="btn-secondary">Next page</Link> : <span />}
      </nav>
      </div>
    </div>
  )
}
