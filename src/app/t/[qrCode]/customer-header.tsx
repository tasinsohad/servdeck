import Image from 'next/image'
import Link from 'next/link'
import { dictionaries, type Lang } from '@/lib/i18n'
import { publicImageUrl } from '@/lib/images'
import type { CustomerMenu } from '@/lib/menu/types'
import { LanguageToggle } from './language-toggle'

type Props = { menu: CustomerMenu; lang: Lang; link: { href: string; label: string } }

/** Restaurant name, logo and table, a link to the other customer page, and the EN/বাংলা toggle. */
export function CustomerHeader({ menu, lang, link }: Props) {
  const t = dictionaries[lang]
  const { restaurant, table } = menu
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-white px-4 py-3">
      {restaurant.logoPath && (
        <Image
          src={publicImageUrl(restaurant.logoPath)}
          alt={t.logoAlt(restaurant.name)}
          width={48}
          height={48}
          className="h-10 w-10 shrink-0 rounded-lg object-cover"
        />
      )}
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-lg font-semibold text-ink">{restaurant.name}</h1>
        <p className="mt-0.5 inline-block rounded-full bg-mist px-2.5 py-0.5 text-sm font-medium text-neutral-700">{t.table(table.label)}</p>
        <Link href={link.href} className="ml-3 inline-flex min-h-6 text-sm font-medium text-brand underline">
          {link.label}
        </Link>
      </div>
      <LanguageToggle lang={lang} label={t.languageLabel} />
    </header>
  )
}
