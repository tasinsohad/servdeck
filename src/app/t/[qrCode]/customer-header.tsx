'use client'

import Image from 'next/image'
import Link from 'next/link'
import { ClockIcon } from '@/components/icons'
import { LogoMark } from '@/components/logo'
import { dictionaries, type Lang } from '@/lib/i18n'
import { publicImageUrl } from '@/lib/images'
import type { CustomerMenu } from '@/lib/menu/types'
import { useCustomerLang } from './lang-context'
import { LanguageToggle } from './language-toggle'

type Props = {
  menu: CustomerMenu
  lang: Lang
  link?: { href: string; label: string; kind?: 'table' | 'menu' }
  /** The menu page makes the header and its category tabs sticky together, so it turns this off. */
  sticky?: boolean
}

/** Restaurant logo and name, table pill, EN/বাংলা toggle, the average wait, and a link to the other customer page. */
export function CustomerHeader({ menu, lang: fallbackLang, link, sticky = true }: Props) {
  const lang = useCustomerLang()?.lang ?? fallbackLang
  const t = dictionaries[lang]
  const linkLabel = !link ? null : link.kind === 'table' ? t.myTable : link.kind === 'menu' ? t.menuLink : link.label
  const { restaurant, table } = menu
  return (
    <header className={`border-b border-line bg-white ${sticky ? 'sticky top-0 z-30' : ''}`}>
      <div className="px-4 pb-2.5 pt-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {restaurant.logoPath ? (
              <Image
                src={publicImageUrl(restaurant.logoPath)}
                alt={t.logoAlt(restaurant.name)}
                width={32}
                height={32}
                sizes="32px"
                priority
                className="h-8 w-8 shrink-0 rounded-lg border border-line object-cover"
              />
            ) : (
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-ink">
                <LogoMark tone="light" className="h-5 w-5" />
              </span>
            )}
            <div className="min-w-0">
              <h1 className="truncate text-[14px] font-bold leading-tight tracking-tight text-ink">{restaurant.name}</h1>
              <p className="mt-0.5 flex items-center gap-1 text-[11px] leading-none text-neutral-600">
                <span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full bg-brand" />
                {table ? t.dineIn : t.takeaway}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="inline-flex items-center rounded-full border border-line bg-mist px-2.5 py-1 text-[11px] font-semibold tracking-wide text-ink">
              {table ? t.table(table.label) : t.takeaway}
            </span>
            <LanguageToggle lang={lang} label={t.languageLabel} />
          </div>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-mist pt-2 text-[11.5px] text-neutral-600">
          {restaurant.defaultWaitMinutes ? (
            <p className="flex items-center gap-1.5">
              <ClockIcon className="h-3.5 w-3.5" />
              <span>
                {t.averageWait} <span className="font-medium text-ink">{t.waitMinutes(restaurant.defaultWaitMinutes)}</span>
              </span>
            </p>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <span className="rounded border border-line bg-white px-1.5 py-0.5 text-[11px]">{t.noLogin}</span>
            {link && (
              <Link href={link.href} className="inline-flex min-h-6 items-center text-[12px] font-semibold text-brand underline">
                {linkLabel}
              </Link>
            )}
          </div>
        </div>
      </div>
    </header>
  )
}
