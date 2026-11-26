'use client'

import Image from 'next/image'
import { useState } from 'react'
import { dictionaries, localized, type Lang } from '@/lib/i18n'
import { formatTaka } from '@/lib/money'
import { publicImageUrl } from '@/lib/images'
import type { CustomerMenu, MenuItem } from '@/lib/menu/types'
import { CartPanel } from './cart-panel'
import { DishSheet } from './dish-sheet'
import { useCart } from './use-cart'

export type MenuViewProps = { menu: CustomerMenu; lang: Lang; qrCode: string }

export function MenuView({ menu, lang, qrCode }: MenuViewProps) {
  const t = dictionaries[lang]
  const cart = useCart(qrCode, menu)
  const [openItemId, setOpenItemId] = useState<string | null>(null)
  const [cartOpen, setCartOpen] = useState(false)
  const [added, setAdded] = useState(false)

  const canOrder = !menu.restaurant.orderingPaused
  const categories = menu.categories.filter((category) => category.items.length > 0)
  const openItem = categories.flatMap((category) => category.items).find((item) => item.id === openItemId)

  return (
    <>
      {cart.dropped > 0 && (
        <p role="status" className="mx-4 mt-3 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
          {t.cartChanged}
        </p>
      )}

      {categories.length === 0 ? (
        <p className="p-4 text-neutral-600">{t.emptyMenu}</p>
      ) : (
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
                    <DishCard item={item} lang={lang} canOrder={canOrder} onOpen={() => setOpenItemId(item.id)} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}

      {cart.count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background p-3">
          <div className="mx-auto flex max-w-2xl items-center gap-3">
            {added && <p role="status" className="text-sm text-green-700">{t.added}</p>}
            <button
              type="button"
              className="btn ml-auto"
              onClick={() => {
                setCartOpen(true)
                setAdded(false)
              }}
            >
              {t.viewCart(cart.count, formatTaka(cart.total))}
            </button>
          </div>
        </div>
      )}

      {openItem && canOrder && openItem.available && (
        <DishSheet
          key={openItem.id}
          item={openItem}
          lang={lang}
          onClose={() => setOpenItemId(null)}
          onAdd={(line) => {
            cart.add(line)
            setOpenItemId(null)
            setAdded(true)
          }}
        />
      )}

      {cartOpen && (
        <CartPanel
          lang={lang}
          lines={cart.lines}
          total={cart.total}
          onQty={cart.setQty}
          onRemove={cart.remove}
          onClose={() => setCartOpen(false)}
        />
      )}
    </>
  )
}

type DishCardProps = { item: MenuItem; lang: Lang; canOrder: boolean; onOpen: () => void }

function DishCard({ item, lang, canOrder, onOpen }: DishCardProps) {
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
        <div className="mt-2 flex items-center gap-3">
          <p className="whitespace-nowrap font-medium">{formatTaka(item.price)}</p>
          {item.available ? (
            <button
              type="button"
              disabled={!canOrder}
              onClick={onOpen}
              aria-label={t.addDish(name)}
              className="btn-secondary ml-auto"
            >
              {t.add}
            </button>
          ) : (
            <p className="ml-auto text-sm font-medium">{t.unavailableToday}</p>
          )}
        </div>
      </div>
    </article>
  )
}
