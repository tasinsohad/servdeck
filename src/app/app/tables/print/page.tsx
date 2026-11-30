import Image from 'next/image'
import Link from 'next/link'
import { QrIcon } from '@/components/icons'
import { EmptyState, PageHeader } from '@/components/page-header'
import { LogoMark } from '@/components/logo'
import { requireStaff } from '@/lib/auth/staff'
import { staffText } from '@/lib/i18n/staff'
import { createClient } from '@/lib/supabase/server'
import { sortByLabel } from '@/lib/tables'
import { counterQr, requestSiteUrl, tableQr } from '@/lib/site-server'
import { publicImageUrl } from '@/lib/images'
import { PrintButton } from './print-button'

export default async function PrintQrCodesPage() {
  const staff = await requireStaff(['manager'])
  const t = staffText(staff.lang)
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('tables')
    .select('id, label, qr_code')
    .eq('restaurant_id', staff.restaurantId)
    .eq('active', true)
  if (error) throw error
  const { data: restaurant, error: restaurantError } = await supabase
    .from('restaurants')
    .select('takeaway_qr_code')
    .eq('id', staff.restaurantId)
    .single()
  if (restaurantError) throw restaurantError

  const base = await requestSiteUrl()
  const cards = await Promise.all(
    sortByLabel(data).map(async (table) => ({ ...table, ...(await tableQr(table.qr_code, base)) })),
  )
  const counter = await counterQr(restaurant.takeaway_qr_code, base)

  const logoUrl = staff.restaurantLogoPath ? publicImageUrl(staff.restaurantLogoPath) : null

  return (
    <div>
      <div className="mb-6 print:hidden">
        <PageHeader
          eyebrow={t.tables.printEyebrow}
          title={t.tables.printTitle}
          description={t.tables.printDescription}
          actions={
            <>
              <Link href="/app/tables" className="btn-secondary">{t.tables.backToTables}</Link>
              <PrintButton />
            </>
          }
        />
      </div>
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 print:grid-cols-2 print:gap-4">
        <article
          data-testid="takeaway-qr-card"
          className="break-inside-avoid rounded-lg border border-neutral-300 bg-white p-6 text-center text-black"
        >
          {logoUrl && (
            // eager: lazily loaded images can be missing from the printout
            <Image
              src={logoUrl}
              alt={t.common.logoAlt(staff.restaurantName)}
              width={64}
              height={64}
              sizes="64px"
              loading="eager"
              className="mx-auto mb-2 h-16 w-16 object-contain"
            />
          )}
          <p className="text-lg font-semibold">{staff.restaurantName}</p>
          <p className="mt-2 inline-block rounded-md bg-mist px-4 py-1 text-2xl font-bold print:bg-white print:ring-1 print:ring-black">
            {staffText('en').tables.cardTakeaway} · <span lang="bn">{staffText('bn').tables.cardTakeaway}</span>
          </p>
          <div role="img" aria-label={t.tables.takeawayQrTitle} className="mx-auto my-4 w-48" dangerouslySetInnerHTML={{ __html: counter.svg }} />
          <p className="font-medium">{staffText('en').tables.cardScanTakeaway}</p>
          <p className="font-medium" lang="bn">{staffText('bn').tables.cardScanTakeaway}</p>
          <p className="mt-2 break-all text-xs text-neutral-500 print:text-black">{counter.url}</p>
          <div className="mt-3 flex items-center justify-center gap-1.5 text-xs text-neutral-500 print:text-black">
            <LogoMark className="h-4 w-4" />
            <span>{t.tables.cardPoweredBy}</span>
          </div>
        </article>
        {cards.map((card) => (
          <article
            key={card.id}
            data-testid="qr-card"
            className="break-inside-avoid rounded-lg border border-neutral-300 bg-white p-6 text-center text-black"
          >
            {logoUrl && (
              // eager: lazily loaded images can be missing from the printout
              <Image
                src={logoUrl}
                alt={t.common.logoAlt(staff.restaurantName)}
                width={64}
                height={64}
                sizes="64px"
                loading="eager"
                className="mx-auto mb-2 h-16 w-16 object-contain"
              />
            )}
            <p className="text-lg font-semibold">{staff.restaurantName}</p>
            <p className="mt-2 inline-block rounded-md bg-mist px-4 py-1 text-3xl font-bold print:bg-white print:ring-1 print:ring-black">{card.label}</p>
            <div role="img" aria-label={t.tables.qrFor(card.label)} className="mx-auto my-4 w-48" dangerouslySetInnerHTML={{ __html: card.svg }} />
            <p className="font-medium">{staffText('en').tables.cardScan}</p>
            <p className="font-medium" lang="bn">{staffText('bn').tables.cardScan}</p>
            <p className="mt-2 break-all text-xs text-neutral-500 print:text-black">{card.url}</p>
            <div className="mt-3 flex items-center justify-center gap-1.5 text-xs text-neutral-500 print:text-black">
              <LogoMark className="h-4 w-4" />
              <span>{t.tables.cardPoweredBy}</span>
            </div>
          </article>
        ))}
      </div>
      {cards.length === 0 && (
        <div className="card mt-6 print:hidden">
          <EmptyState icon={<QrIcon className="h-5 w-5" />}>
            {t.tables.noActive} <Link href="/app/tables" className="font-medium text-brand-strong underline">{t.tables.addTablesLink}</Link>
          </EmptyState>
        </div>
      )}
    </div>
  )
}
