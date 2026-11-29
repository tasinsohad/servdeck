import { notFound } from 'next/navigation'
import { parseId } from '@/lib/actions'
import { requireStaff } from '@/lib/auth/staff'
import { billForPrintSchema } from '@/lib/bill/schemas'
import { billReceipt } from '@/lib/print/receipt'
import { createClient } from '@/lib/supabase/server'
import { ReceiptView } from './receipt-view'

type Params = Promise<{ sessionId: string }>
type Search = Promise<{ w?: string; autoprint?: string }>
type Props = { params: Params; searchParams: Search }

/** A bill as a receipt for a 58 or 80 mm printer (browser print). Any staff role; a tab not paid yet prints NOT PAID. */
export default async function PrintBillPage({ params, searchParams }: Props) {
  const staff = await requireStaff()
  const id = parseId((await params).sessionId)
  if (!id) notFound()
  const query = await searchParams
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_bill_for_print', { p_session_id: id })
  if (error) {
    if (error.code === 'P0002' || error.code === '42501') notFound()
    throw error
  }
  const parsed = billForPrintSchema.safeParse(data)
  if (!parsed.success) throw new Error(`get_bill_for_print: unexpected shape: ${parsed.error.message}`)
  const doc = billReceipt(parsed.data, staff.lang)
  return (
    <ReceiptView
      doc={doc}
      tableLabel={parsed.data.tableLabel}
      restaurantName={parsed.data.restaurant.name}
      initialWidth={query.w === '58' ? 58 : 80}
      autoPrint={query.autoprint === '1'}
    />
  )
}
