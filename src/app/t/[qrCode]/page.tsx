import type { Metadata } from 'next'
import { Notice } from '@/components/notice'
import { dictionaries } from '@/lib/i18n'
import { getLang } from '@/lib/i18n-server'
import { CustomerHeader } from './customer-header'
import { MenuView } from './menu-view'
import { MenuHelp } from './menu-help'
import { loadCustomerMenu, loadTab } from './load'

// Table pages are reached by scanning a QR code; they must never show up in search results.
export const metadata: Metadata = {
  title: 'Menu',
  robots: { index: false, follow: false },
}

export default async function CustomerTablePage({ params }: { params: Promise<{ qrCode: string }> }) {
  const { qrCode } = await params
  const lang = await getLang()
  const t = dictionaries[lang]
  const [loaded, snapshot] = await Promise.all([loadCustomerMenu(qrCode, lang), loadTab(qrCode)])
  if (loaded.kind === 'notice') return <Notice title={loaded.title} body={loaded.body} lang={lang} />

  const { menu } = loaded
  return (
    <main lang={lang} className="mx-auto min-h-dvh max-w-lg bg-paper pb-40">
      <MenuView
        menu={menu}
        lang={lang}
        qrCode={qrCode}
        header={<CustomerHeader menu={menu} lang={lang} link={{ href: `/t/${qrCode}/table`, label: t.myTable }} sticky={false} />}
        banner={
          menu.restaurant.orderingPaused ? (
            <p role="status" className="mx-4 mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {t.pausedBanner}
            </p>
          ) : null
        }
      />
      {snapshot && <MenuHelp qrCode={qrCode} lang={lang} initial={snapshot} />}
    </main>
  )
}
