import Link from 'next/link'
import { PrinterIcon, QrIcon } from '@/components/icons'
import { EmptyState, PageHeader } from '@/components/page-header'
import { loadCachedTables } from '@/lib/app/cached-setup'
import { requireStaff } from '@/lib/auth/staff'
import { staffText } from '@/lib/i18n/staff'
import { publicImageUrl } from '@/lib/images'
import { renderQr } from '@/lib/qr/render'
import { loadQrSettings } from '@/lib/qr/settings-server'
import { counterUrl, tableUrl } from '@/lib/site'
import { requestSiteUrl } from '@/lib/site-server'
import { AddTablesAction } from './add-tables-form'
import { TableRow } from './table-row'
import { TakeawayQrCard } from './takeaway-qr-card'

export default async function TablesPage() {
  const staff = await requireStaff(['manager'])
  const t = staffText(staff.lang)
  const base = await requestSiteUrl()
  const [rows, settings] = await Promise.all([
    loadCachedTables(staff.restaurantId),
    loadQrSettings(staff.restaurantId),
  ])
  const logoHref = settings.logoPath ? publicImageUrl(settings.logoPath) : null
  const counter = settings.counterCode
    ? {
        code: settings.counterCode,
        url: counterUrl(settings.counterCode, base),
        svg: renderQr(counterUrl(settings.counterCode, base), settings.style, logoHref),
      }
    : null
  // Drawn per request with the saved design (cheap: one matrix per table), so a new design shows at once.
  const tables = rows.map((table) => {
    const url = tableUrl(table.qr_code, base)
    return { ...table, qr: { url, svg: renderQr(url, settings.style, logoHref) } }
  })

  const active = tables.filter((table) => table.active).length
  return (
    <section className="max-w-5xl space-y-6">
      <PageHeader
        eyebrow={t.tables.eyebrow}
        title={t.tables.title}
        description={t.tables.description(tables.length, active)}
        actions={
          <>
            <Link href="/app/tables/qr" className="btn-secondary min-h-10">
              <QrIcon />
              {t.tables.qrDesign}
            </Link>
            {tables.length > 0 && (
              <Link href="/app/tables/print" className="btn-secondary min-h-10">
                <PrinterIcon />
                {t.tables.printQr}
              </Link>
            )}
            <AddTablesAction />
          </>
        }
      />
      {counter && <TakeawayQrCard lang={staff.lang} code={counter.code} url={counter.url} svg={counter.svg} />}
      {tables.length === 0 ? (
        <div className="card">
          <EmptyState icon={<QrIcon className="h-5 w-5" />} action={<AddTablesAction />}>
            {t.tables.empty}
          </EmptyState>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm max-sm:block">
            <thead className="max-sm:hidden">
              <tr className="bg-mist text-xs font-semibold uppercase tracking-wide text-neutral-600">
                <th className="px-3 py-3 sm:px-5">{t.tables.colLabel}</th>
                <th className="px-3 py-3 sm:px-5">{t.tables.colStatus}</th>
                <th className="px-3 py-3 sm:px-5">{t.tables.colQr}</th>
                <th className="px-3 py-3 text-right sm:px-5">{t.tables.colActions}</th>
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
