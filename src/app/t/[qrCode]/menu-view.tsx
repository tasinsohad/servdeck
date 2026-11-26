'use client'

import Image from 'next/image'
import { dictionaries, localized, type Lang } from '@/lib/i18n'
import { formatTaka } from '@/lib/money'
import { publicImageUrl } from '@/lib/images'
import type { CustomerMenu, MenuItem } from '@/lib/menu/types'

export type MenuViewProps = { menu: CustomerMenu; lang: Lang; qrCode: string }

export function MenuView({ menu, lang }: MenuViewProps) {
  const t = dictionaries[lang]
  const categories = menu.categories.filter((category) => category.items.length > 0)
  if (categories.length === 0) return <p className="p-4 text-neutral-600">{t.emptyMenu}</p>

  return (
    <>
      <nav aria-label={t.sections} className="sticky top-0 z-10 flex gap-2 overflow-x-auto border-b bg-background px-4 py-2">
        {categories.map((category) => (
          <a key={category.id} href={`#category-${category.id}`} className="shrink-0 rounded-full border px-3 py-1 text-sm">
            {localized(lang, category.nameEn, category.nameBn)}
          </a>
        ))}
      </nav>
      {categories.map((category) => (
        <section
          key={category.id}
          id={`category-${category.id}`}
          aria-labelledby={`category-heading-${category.id}`}
          className="scroll-mt-14 px-4 pt-6"
        >
          <h2 id={`category-heading-${category.id}`} className="mb-3 text-lg font-semibold">
            {localized(lang, category.nameEn, category.nameBn)}
          </h2>
          <ul className="space-y-3">
            {category.items.map((item) => (
              <li key={item.id}>
                <DishCard item={item} lang={lang} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

function DishCard({ item, lang }: { item: MenuItem; lang: Lang }) {
  const t = dictionaries[lang]
  const name = localized(lang, item.nameEn, item.nameBn)
  const description = localized(lang, item.descriptionEn, item.descriptionBn)
  const headingId = `dish-${item.id}`
  return (
    <article aria-labelledby={headingId} className={`flex gap-3 rounded-lg border p-3 ${item.available ? '' : 'opacity-50'}`}>
      {item.photoPath && (
        <Image
          src={publicImageUrl(item.photoPath)}
          alt=""
          width={96}
          height={96}
          className="h-24 w-24 shrink-0 rounded-md object-cover"
        />
      )}
      <div className="min-w-0 flex-1">
        <h3 id={headingId} className="font-medium">{name}</h3>
        {description && <p className="mt-1 line-clamp-2 text-sm text-neutral-600">{description}</p>}
        <p className="mt-2 whitespace-nowrap font-medium">{formatTaka(item.price)}</p>
        {!item.available && <p className="mt-1 text-sm font-medium">{t.unavailableToday}</p>}
      </div>
    </article>
  )
}
