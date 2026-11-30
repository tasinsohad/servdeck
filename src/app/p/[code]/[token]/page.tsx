import type { Metadata } from 'next'
import Link from 'next/link'
import { dictionaries } from '@/lib/i18n'
import { getLang } from '@/lib/i18n-server'
import { CustomerHeader } from '@/app/t/[qrCode]/customer-header'
import { CustomerLangProvider, CustomerMain } from '@/app/t/[qrCode]/lang-context'
import { loadParcelSnapshot } from '../load'
import { ParcelStatus } from './parcel-status'

export const metadata: Metadata = {
  title: 'Parcel status',
  robots: { index: false, follow: false },
}

export default async function ParcelStatusPage({
  params,
}: {
  params: Promise<{ code: string; token: string }>
}) {
  const { code, token } = await params
  const lang = await getLang()
  const t = dictionaries[lang]
  const snapshot = await loadParcelSnapshot(token)

  if (!snapshot) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 bg-paper px-4">
        <div role="alert" className="card space-y-2 p-6 text-center">
          <h1 className="text-lg font-bold text-ink">{t.parcelNotFound}</h1>
          <p className="text-sm text-neutral-600">{t.parcelNotFoundHint}</p>
        </div>
        <Link href={`/p/${code}`} className="btn-action min-h-12 w-full justify-center">
          {t.orderAnotherParcel}
        </Link>
      </main>
    )
  }

  const headerMenu = {
    table: null,
    restaurant: {
      id: 'counter',
      name: snapshot.restaurant.name,
      logoPath: snapshot.restaurant.logoPath,
      orderingPaused: false,
    },
    categories: [],
  }

  return (
    <CustomerLangProvider initialLang={lang}>
      <CustomerMain fallbackLang={lang} className="mx-auto min-h-dvh max-w-lg bg-paper pb-16">
        <CustomerHeader
          menu={headerMenu}
          lang={lang}
          link={{ href: `/p/${code}`, label: t.menuLink, kind: 'menu' }}
        />
        <ParcelStatus code={code} token={token} lang={lang} initial={snapshot} />
      </CustomerMain>
    </CustomerLangProvider>
  )
}
