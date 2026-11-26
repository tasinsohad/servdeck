import type { Metadata } from 'next'
import { createClient } from '@/lib/supabase/server'
import { Notice } from '@/components/notice'

// Table pages are reached by scanning a QR code; they must never show up in search results.
export const metadata: Metadata = {
  title: 'Menu',
  robots: { index: false, follow: false },
}

export default async function CustomerTablePage({ params }: { params: Promise<{ qrCode: string }> }) {
  const { qrCode } = await params
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_table_by_qr', { p_code: qrCode })
  if (error) throw error

  const table = data?.[0]
  if (!table) {
    return <Notice title="This code is no longer active" body="Please ask a staff member for help." />
  }
  if (table.restaurant_status === 'suspended') {
    return (
      <Notice
        title={`${table.restaurant_name} is temporarily unavailable`}
        body="Please ask a staff member for help."
      />
    )
  }

  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="text-2xl font-semibold">{table.restaurant_name}</h1>
      <p className="mt-1 text-neutral-600">Table {table.table_label}</p>
      {table.ordering_paused && (
        <p role="status" className="mt-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
          Ordering is paused right now. You can still browse the menu.
        </p>
      )}
      <p className="mt-6 text-neutral-600">The menu will appear here.</p>
    </main>
  )
}
