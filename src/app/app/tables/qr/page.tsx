import Link from 'next/link'
import { PageHeader } from '@/components/page-header'
import { requireStaff } from '@/lib/auth/staff'
import { staffText } from '@/lib/i18n/staff'
import { publicImageUrl } from '@/lib/images'
import { cardInput } from '@/lib/qr/card-input'
import { loadQrSettings } from '@/lib/qr/settings-server'
import { tableUrl } from '@/lib/site'
import { requestSiteUrl } from '@/lib/site-server'
import { createClient } from '@/lib/supabase/server'
import { sortByLabel } from '@/lib/tables'
import { QrDesigner } from './qr-designer'

/** Placeholder code for the preview when the restaurant has no table yet (32 characters, like real codes). */
const SAMPLE_CODE = '0123456789abcdef0123456789abcdef'

export default async function QrDesignPage() {
  const staff = await requireStaff(['manager'])
  const t = staffText(staff.lang)
  const supabase = await createClient()
  const [settings, base, tables] = await Promise.all([
    loadQrSettings(staff.restaurantId),
    requestSiteUrl(),
    supabase.from('tables').select('label, qr_code').eq('restaurant_id', staff.restaurantId).eq('active', true),
  ])
  if (tables.error) throw tables.error
  const first = sortByLabel(tables.data)[0]
  const logoHref = settings.logoPath ? publicImageUrl(settings.logoPath) : null
  const sample = cardInput({
    url: tableUrl(first?.qr_code ?? SAMPLE_CODE, base),
    label: first?.label ?? 'T1',
    restaurantName: settings.restaurantName,
    logoHref,
    lang: staff.lang,
  })

  return (
    <section className="max-w-6xl space-y-6">
      <PageHeader
        eyebrow={t.tables.qr.eyebrow}
        title={t.tables.qr.title}
        description={t.tables.qr.description}
        actions={
          <>
            <Link href="/app/tables" className="btn-secondary min-h-10">{t.tables.backToTables}</Link>
            <Link href="/app/tables/print" className="btn-secondary min-h-10">{t.tables.qr.print}</Link>
          </>
        }
      />
      <QrDesigner initial={settings.style} removable={settings.brandingRemovable} sample={sample} hasLogo={logoHref !== null} />
    </section>
  )
}
