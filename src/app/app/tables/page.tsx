import Link from 'next/link'
import { PrinterIcon, QrIcon } from '@/components/icons'
import { EmptyState, PageHeader } from '@/components/page-header'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { sortByLabel } from '@/lib/tables'
import { requestSiteUrl, tableQr } from '@/lib/site-server'
import { AddTablesAction } from './add-tables-form'
import { TableRow } from './table-row'

export default async function TablesPage() {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('tables')
    .select('id, label, qr_code, active')
    .eq('restaurant_id', staff.restaurantId)
  if (error) throw error
  const base = await requestSiteUrl()
  const tables = await Promise.all(
    sortByLabel(data).map(async (table) => ({ ...table, qr: await tableQr(table.qr_code, base) })),
  )

  const active = tables.filter((table) => table.active).length
  return (
    <section className="max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Setup"
        title="Tables"
        description={`Each table gets its own QR code. ${tables.length} table${tables.length === 1 ? '' : 's'}, ${active} active.`}
        actions={
          <>
            {tables.length > 0 && (
              <Link href="/app/tables/print" className="btn-secondary min-h-10">
                <PrinterIcon />
                Print QR codes
              </Link>
            )}
            <AddTablesAction />
          </>
        }
      />
      {tables.length === 0 ? (
        <div className="card">
          <EmptyState icon={<QrIcon className="h-5 w-5" />} action={<AddTablesAction />}>
            No tables yet. Add your first table to get a QR code.
          </EmptyState>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm max-sm:block">
            <thead className="max-sm:hidden">
              <tr className="bg-mist text-xs font-semibold uppercase tracking-wide text-neutral-600">
                <th className="px-3 py-3 sm:px-5">Label</th>
                <th className="px-3 py-3 sm:px-5">Status</th>
                <th className="px-3 py-3 sm:px-5">QR code</th>
                <th className="px-3 py-3 text-right sm:px-5">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line max-sm:block">
              {tables.map((table) => (
                <TableRow key={table.id} table={table} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
