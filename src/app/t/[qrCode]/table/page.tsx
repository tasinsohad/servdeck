import type { Metadata } from 'next'
import { Notice } from '@/components/notice'
import { dictionaries } from '@/lib/i18n'
import { getLang } from '@/lib/i18n-server'
import { readGuestDeviceId } from '@/lib/orders/guest-device'
import { CustomerHeader } from '../customer-header'
import { GuestDevice } from '../guest-device'
import { CustomerLangProvider, CustomerMain } from '../lang-context'
import { loadCustomerMenu, loadTab } from '../load'
import { TabView } from './tab-view'

export const metadata: Metadata = {
  title: 'My table',
  robots: { index: false, follow: false },
}

export default async function MyTablePage({ params }: { params: Promise<{ qrCode: string }> }) {
  const { qrCode } = await params
  const lang = await getLang()
  const t = dictionaries[lang]
  // Both reads at once: one round trip of waiting instead of two.
  const [loaded, snapshot, deviceId] = await Promise.all([
    loadCustomerMenu(qrCode, lang),
    loadTab(qrCode),
    readGuestDeviceId(),
  ])
  if (loaded.kind === 'notice') return <Notice title={loaded.title} body={loaded.body} lang={lang} />
  if (!snapshot) return <Notice title={t.codeInactive} body={t.askStaff} lang={lang} />

  return (
    <CustomerLangProvider initialLang={lang}>
      <CustomerMain fallbackLang={lang} className="mx-auto max-w-lg pb-40">
        {!deviceId && <GuestDevice qrCode={qrCode} />}
        <CustomerHeader
          menu={loaded.menu}
          lang={lang}
          link={{ href: `/t/${qrCode}`, label: t.menuLink, kind: 'menu' }}
        />
        <TabView qrCode={qrCode} lang={lang} initial={snapshot} />
      </CustomerMain>
    </CustomerLangProvider>
  )
}
