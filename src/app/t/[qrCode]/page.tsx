import type { Metadata } from 'next'
import Image from 'next/image'
import { createClient } from '@/lib/supabase/server'
import { Notice } from '@/components/notice'
import { dictionaries } from '@/lib/i18n'
import { getLang } from '@/lib/i18n-server'
import { publicImageUrl } from '@/lib/images'
import type { CustomerMenu } from '@/lib/menu/types'
import { LanguageToggle } from './language-toggle'
import { MenuView } from './menu-view'

// Table pages are reached by scanning a QR code; they must never show up in search results.
export const metadata: Metadata = {
  title: 'Menu',
  robots: { index: false, follow: false },
}

export default async function CustomerTablePage({ params }: { params: Promise<{ qrCode: string }> }) {
  const { qrCode } = await params
  const lang = await getLang()
  const t = dictionaries[lang]
  const supabase = await createClient()

  const { data, error } = await supabase.rpc('get_menu_by_qr', { p_code: qrCode })
  if (error) throw error
  // Our own security-definer function: its JSON is exactly CustomerMenu (see the menu migration).
  const menu = data as unknown as CustomerMenu | null

  if (!menu) {
    // No menu: tell a suspended restaurant apart from an unknown or disabled code.
    const { data: tables, error: tableError } = await supabase.rpc('get_table_by_qr', { p_code: qrCode })
    if (tableError) throw tableError
    const table = tables?.[0]
    if (table?.restaurant_status === 'suspended') {
      return <Notice title={t.restaurantUnavailable(table.restaurant_name)} body={t.askStaff} lang={lang} />
    }
    return <Notice title={t.codeInactive} body={t.askStaff} lang={lang} />
  }

  const { restaurant, table } = menu
  return (
    <main lang={lang} className="mx-auto max-w-2xl pb-28">
      <header className="flex items-center gap-3 p-4">
        {restaurant.logoPath && (
          <Image
            src={publicImageUrl(restaurant.logoPath)}
            alt={t.logoAlt(restaurant.name)}
            width={48}
            height={48}
            className="h-12 w-12 shrink-0 rounded-md object-cover"
          />
        )}
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold">{restaurant.name}</h1>
          <p className="text-neutral-600">{t.table(table.label)}</p>
        </div>
        <LanguageToggle lang={lang} label={t.languageLabel} />
      </header>
      {restaurant.orderingPaused && (
        <p role="status" className="mx-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
          {t.pausedBanner}
        </p>
      )}
      <MenuView menu={menu} lang={lang} qrCode={qrCode} />
    </main>
  )
}
