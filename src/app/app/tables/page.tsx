import Link from 'next/link'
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
      <div className="flex items-center gap-4">
        <h1 className="text-xl font-semibold">Tables</h1>
        {tables.length > 0 && (
          <Link href="/app/tables/print" className="btn-secondary">Print QR codes</Link>
        )}
      </div>
      <AddTablesForm />
      {tables.length === 0 ? (
        <p className="text-neutral-600">No tables yet.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2 pr-4">Label</th>
              <th className="py-2 pr-4">Status</th>
              <th className="py-2 pr-4">QR code</th>
              <th className="py-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {tables.map((table) => (
              <TableRow key={table.id} table={table} />
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
