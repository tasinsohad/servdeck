import type { Metadata } from 'next'
import { ActivityTracker } from '@/components/activity-tracker'
import { Notice } from '@/components/notice'
import { getLang } from '@/lib/i18n-server'
import { CustomerHeader } from '@/app/t/[qrCode]/customer-header'
import { CustomerLangProvider, CustomerMain } from '@/app/t/[qrCode]/lang-context'
import { MenuView } from '@/app/t/[qrCode]/menu-view'
import { LastParcelLink } from './last-parcel-link'
import { loadCounterMenu } from './load'

export const metadata: Metadata = {
  title: 'Takeaway menu',
  robots: { index: false, follow: false },
}

export default async function CounterMenuPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const lang = await getLang()
  const loaded = await loadCounterMenu(code, lang)
  if (loaded.kind === 'notice') return <Notice title={loaded.title} body={loaded.body} lang={lang} />

  const { menu } = loaded
  return (
    <CustomerLangProvider initialLang={lang}>
      <CustomerMain fallbackLang={lang} className="mx-auto min-h-dvh max-w-lg bg-paper pb-40">
        <ActivityTracker restaurantId={menu.restaurant.id} actor="guest" />
        <MenuView
          menu={menu}
          lang={lang}
          qrCode={code}
          mode="takeaway"
          header={<CustomerHeader menu={menu} lang={lang} sticky={false} />}
          topSlot={<LastParcelLink code={code} lang={lang} />}
        />
      </CustomerMain>
    </CustomerLangProvider>
  )
}
