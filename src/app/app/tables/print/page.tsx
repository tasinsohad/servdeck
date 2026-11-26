import Image from 'next/image'
import Link from 'next/link'
import QRCode from 'qrcode'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { sortByLabel } from '@/lib/tables'
import { tableUrl } from '@/lib/site'
import { publicImageUrl } from '@/lib/images'
import { PrintButton } from './print-button'

export default async function PrintQrCodesPage() {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('tables')
    .select('id, label, qr_code')
    .eq('restaurant_id', staff.restaurantId)
    .eq('active', true)
  if (error) throw error

  const cards = await Promise.all(
    sortByLabel(data).map(async (table) => {
      const url = tableUrl(table.qr_code)
      const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })
      return { ...table, url, svg }
    }),
  )

  const logoUrl = staff.restaurantLogoPath ? publicImageUrl(staff.restaurantLogoPath) : null

  return (
    <div>
      <div className="mb-6 flex items-center gap-4 print:hidden">
        <h1 className="text-xl font-semibold">QR codes</h1>
        {cards.length > 0 && <PrintButton />}
        <Link href="/app/tables" className="text-sm underline">Back to tables</Link>
      </div>
      {cards.length === 0 ? (
        <p className="text-neutral-600">
          No active tables yet. <Link href="/app/tables" className="underline">Add tables</Link>
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 print:grid-cols-2 print:gap-4">
          {cards.map((card) => (
            <article
              key={card.id}
              data-testid="qr-card"
              className="break-inside-avoid rounded-lg border border-neutral-300 p-6 text-center"
            >
              {logoUrl && (
                // eager: lazily loaded images can be missing from the printout
                <Image
                  src={logoUrl}
                  alt={`${staff.restaurantName} logo`}
                  width={64}
                  height={64}
                  loading="eager"
                  className="mx-auto mb-2 h-16 w-16 object-contain"
                />
              )}
              <p className="text-lg font-semibold">{staff.restaurantName}</p>
              <p className="text-3xl font-bold">{card.label}</p>
              <div className="mx-auto my-4 w-48" dangerouslySetInnerHTML={{ __html: card.svg }} />
              <p className="font-medium">Scan to order</p>
              <p className="font-medium" lang="bn">অর্ডার করতে স্ক্যান করুন</p>
              <p className="mt-2 break-all text-xs text-neutral-500">{card.url}</p>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
