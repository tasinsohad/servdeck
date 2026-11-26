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
        <Link href={link.href} className="text-sm underline">
          {link.label}
        </Link>
      </div>
      <LanguageToggle lang={lang} label={t.languageLabel} />
    </header>
  )
}
