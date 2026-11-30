import Link from 'next/link'
import { QrIcon } from '@/components/icons'
import { EmptyState, PageHeader } from '@/components/page-header'
import { requireStaff } from '@/lib/auth/staff'
import { staffText } from '@/lib/i18n/staff'
import { publicImageUrl } from '@/lib/images'
import { renderCard } from '@/lib/qr/card'
import { cardInput } from '@/lib/qr/card-input'
import { PAGE_RULE, PRINT_LAYOUTS, layoutGrid, paginate, parseLayout } from '@/lib/qr/layouts'
import { loadQrSettings } from '@/lib/qr/settings-server'
import { showsPoweredBy } from '@/lib/qr/style'
import { counterUrl, tableUrl } from '@/lib/site'
import { requestSiteUrl } from '@/lib/site-server'
import { createClient } from '@/lib/supabase/server'
import { sortByLabel } from '@/lib/tables'
import { PrintButton } from './print-button'

/** The print view: every active table's card with the saved design, laid out on A4 or as stickers. */
export default async function PrintQrCodesPage({ searchParams }: { searchParams: Promise<{ layout?: string }> }) {
  const staff = await requireStaff(['manager'])
  const t = staffText(staff.lang)
  const layout = parseLayout((await searchParams).layout)
  const supabase = await createClient()
  const [settings, base, tables] = await Promise.all([
    loadQrSettings(staff.restaurantId),
    requestSiteUrl(),
    supabase.from('tables').select('id, label, qr_code').eq('restaurant_id', staff.restaurantId).eq('active', true),
  ])
  if (tables.error) throw tables.error

  const logoHref = settings.logoPath ? publicImageUrl(settings.logoPath) : null
  const poweredBy = showsPoweredBy(settings.style, settings.brandingRemovable)
  const cards = sortByLabel(tables.data).map((table) => ({
    id: table.id,
    ...renderCard(
      cardInput({ url: tableUrl(table.qr_code, base), label: table.label, restaurantName: settings.restaurantName, logoHref, lang: staff.lang }),
      settings.style,
      poweredBy,
    ),
  }))
  const counterCard = settings.counterCode
    ? [
        {
          id: 'counter',
          ...renderCard(
            cardInput({
              url: counterUrl(settings.counterCode, base),
              label: staffText('en').tables.qr.counterLabel,
              restaurantName: settings.restaurantName,
              logoHref,
              lang: staff.lang,
            }),
            settings.style,
            poweredBy,
          ),
        },
      ]
    : []
  const grid = layoutGrid(layout)
  const pages = paginate([...counterCard, ...cards], layout)

  return (
    <div>
      <style>{PAGE_RULE}</style>
      <div className="mb-6 space-y-4 print:hidden">
        <PageHeader
          eyebrow={t.tables.printEyebrow}
          title={t.tables.printTitle}
          description={t.tables.printDescription}
          actions={
            <>
              <Link href="/app/tables" className="btn-secondary">{t.tables.backToTables}</Link>
              <Link href="/app/tables/qr" className="btn-secondary">{t.tables.qrDesign}</Link>
              {cards.length > 0 && <PrintButton />}
            </>
          }
        />
        <nav aria-label={t.tables.qr.layout} className="flex flex-wrap gap-2">
          {PRINT_LAYOUTS.map((option) => (
            <Link
              key={option}
              href={`/app/tables/print?layout=${option}`}
              aria-current={option === layout ? 'page' : undefined}
              className={`chip min-h-10 px-3 ${option === layout ? 'bg-brand-tint text-brand-strong' : 'bg-mist text-neutral-700'}`}
            >
              {t.tables.qr.layouts[option]}
            </Link>
          ))}
        </nav>
      </div>
      {cards.length === 0 ? (
        <div className="card">
          <EmptyState icon={<QrIcon className="h-5 w-5" />}>
            {t.tables.noActive} <Link href="/app/tables" className="font-medium text-brand-strong underline">{t.tables.addTablesLink}</Link>
          </EmptyState>
        </div>
      ) : (
        <div className="space-y-6 overflow-x-auto print:space-y-0 print:overflow-visible">
          {pages.map((page, index) => (
            <section
              key={index}
              aria-label={t.tables.qr.pageN(index + 1)}
              className="mx-auto bg-white shadow-sm ring-1 ring-line print:shadow-none print:ring-0 [&:not(:last-child)]:break-after-page"
              style={{
                width: '190mm',
                height: '277mm',
                display: 'grid',
                gridTemplateColumns: `repeat(${grid.cols}, ${grid.cellW}mm)`,
                gridTemplateRows: `repeat(${grid.rows}, ${grid.cellH}mm)`,
                gap: `${grid.gap}mm`,
                alignContent: 'start',
                justifyContent: 'center',
              }}
            >
              {page.map((card) => (
                <article
                  key={card.id}
                  data-testid="qr-card"
                  className="flex h-full w-full items-center justify-center overflow-hidden text-black [&>svg]:h-full [&>svg]:w-full [&_text]:[font-family:var(--font-inter),var(--font-bengali),system-ui,sans-serif]"
                  dangerouslySetInnerHTML={{ __html: card.svg }}
                />
              ))}
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
