import Link from 'next/link'
import { PrinterIcon } from '@/components/icons'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { sortByLabel } from '@/lib/tables'
import { requestSiteUrl, tableQr } from '@/lib/site-server'
import { AddTablesForm } from './add-tables-form'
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

  return (
    <section className="max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Tables</h1>
        {tables.length > 0 && (
          <Link href="/app/tables/print" className="btn">
            <PrinterIcon />
            Print QR codes
          </Link>
        )}
      </div>
      <AddTablesForm />
      {tables.length === 0 ? (
        <p className="card p-4 text-neutral-600 sm:p-6">No tables yet.</p>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-mist text-xs font-semibold uppercase tracking-wide text-neutral-500">
                <th className="px-4 py-3">Label</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">QR code</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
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
