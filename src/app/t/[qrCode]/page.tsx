import type { Metadata } from 'next'
import { ActivityTracker } from '@/components/activity-tracker'
import { Notice } from '@/components/notice'
import { dictionaries } from '@/lib/i18n'
import { getLang } from '@/lib/i18n-server'
import { readGuestDeviceId } from '@/lib/orders/guest-device'
import { CustomerHeader } from './customer-header'
import { GuestDevice } from './guest-device'
import { CustomerLangProvider, CustomerMain } from './lang-context'
import { MenuView } from './menu-view'
import { MenuHelp } from './menu-help'
import { VisitLockCard } from './visit-lock-card'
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
  const [loaded, snapshot, deviceId] = await Promise.all([
    loadCustomerMenu(qrCode, lang),
    loadTab(qrCode),
    readGuestDeviceId(),
  ])
  if (loaded.kind === 'notice') return <Notice title={loaded.title} body={loaded.body} lang={lang} />

  const { menu } = loaded
  const header = (
    <CustomerHeader
      menu={menu}
      lang={lang}
      link={{ href: `/t/${qrCode}/table`, label: t.myTable, kind: 'table' }}
      sticky={Boolean(snapshot?.lock)}
    />
  )
  return (
    <CustomerLangProvider initialLang={lang}>
      <CustomerMain fallbackLang={lang} className="mx-auto min-h-dvh max-w-lg bg-paper pb-40">
        {!deviceId && <GuestDevice qrCode={qrCode} />}
        <ActivityTracker
          restaurantId={menu.restaurant.id}
          actor="guest"
          guestSessionId={snapshot?.tab?.id ?? null}
        />
        {snapshot?.lock ? (
          <>
            {header}
            <VisitLockCard qrCode={qrCode} lang={lang} lock={snapshot.lock} />
          </>
        ) : (
          <>
            <MenuView menu={menu} lang={lang} qrCode={qrCode} header={header} />
            {snapshot && <MenuHelp qrCode={qrCode} lang={lang} initial={snapshot} />}
          </>
        )}
      </CustomerMain>
    </CustomerLangProvider>
  )
}
