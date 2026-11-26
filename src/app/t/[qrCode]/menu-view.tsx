'use client'

import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { dictionaries, localized, type Lang } from '@/lib/i18n'
import { formatTaka } from '@/lib/money'
import { publicImageUrl } from '@/lib/images'
import { isOrderable } from '@/lib/menu/pricing'
import type { CustomerMenu, MenuItem } from '@/lib/menu/types'
import { CartPanel } from './cart-panel'
import { DishSheet } from './dish-sheet'
import { useCart } from './use-cart'
import { usePlaceOrder } from './use-place-order'

export type MenuViewProps = { menu: CustomerMenu; lang: Lang; qrCode: string }

const ADDED_MS = 3000

export function MenuView({ menu, lang, qrCode }: MenuViewProps) {
  const t = dictionaries[lang]
  const router = useRouter()
  const cart = useCart(qrCode, menu)
  const [openItemId, setOpenItemId] = useState<string | null>(null)
  const [cartOpen, setCartOpen] = useState(false)
  // iOS Safari does not focus buttons on tap, so remember what opened each dialog explicitly.
  const [opener, setOpener] = useState<HTMLElement | null>(null)
  // Bumped on every add; 0 = nothing to announce. Cleared again after 3 s.
  const [added, setAdded] = useState(0)
  const order = usePlaceOrder(qrCode, {
    onPlaced: () => {
      cart.clear()
      router.push(`/t/${qrCode}/table`)
    },
    onStale: () => router.refresh(),
  })

  useEffect(() => {
    if (added === 0) return
    const timer = setTimeout(() => setAdded(0), ADDED_MS)
    return () => clearTimeout(timer)
  }, [added])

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
                    <DishCard item={item} lang={lang} canOrder={canOrder} onOpen={(trigger) => {
                        setOpener(trigger)
                        setOpenItemId(item.id)
                      }} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}

      {/* A live region must exist before its text changes to be announced, so it is always rendered. */}
      <p role="status" className="pointer-events-none fixed inset-x-0 bottom-20 z-20 flex justify-center">
        {added > 0 && <span className="rounded-full bg-green-700 px-3 py-1 text-sm text-white shadow">{t.added}</span>}
      </p>

      {cart.count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background p-3">
          <div className="mx-auto flex max-w-2xl items-center gap-3">
            <button
              type="button"
              className="btn ml-auto"
              onClick={(event) => {
                setOpener(event.currentTarget)
                setCartOpen(true)
                setAdded(0)
              }}
            >
              {t.viewCart(cart.count, formatTaka(cart.total))}
            </button>
          </div>
        </div>
      )}

      {openItem && canOrder && isOrderable(openItem) && (
        <DishSheet
          key={openItem.id}
          item={openItem}
          lang={lang}
          opener={opener}
          onClose={() => setOpenItemId(null)}
          onAdd={(line) => {
            order.reset()
            cart.add(line)
            setOpenItemId(null)
            setAdded((count) => count + 1)
          }}
        />
      )}

      {cartOpen && (
        <CartPanel
          lang={lang}
          opener={opener}
          lines={cart.lines}
          total={cart.total}
          canOrder={canOrder}
          placing={order.placing}
          failure={order.failure}
          problems={order.problems}
          onQty={(key, qty) => {
            order.reset()
            cart.setQty(key, qty)
          }}
          onRemove={(key) => {
            order.reset()
            cart.remove(key)
          }}
          onPlaceOrder={() => void order.submit(cart.cart)}
          onClose={() => {
            order.reset()
            setCartOpen(false)
          }}
        />
      )}
    </>
  )
}

type DishCardProps = { item: MenuItem; lang: Lang; canOrder: boolean; onOpen: (trigger: HTMLElement) => void }

function DishCard({ item, lang, canOrder, onOpen }: DishCardProps) {
  const t = dictionaries[lang]
  const name = localized(lang, item.nameEn, item.nameBn)
  const description = localized(lang, item.descriptionEn, item.descriptionBn)
  const orderable = isOrderable(item)
  const headingId = `dish-${item.id}`
  return (
    <article
      aria-labelledby={headingId}
      className={`flex gap-3 rounded-lg border p-3 ${orderable ? '' : 'border-dashed bg-neutral-500/10'}`}
    >
      {item.photoPath && (
        <Image
          src={publicImageUrl(item.photoPath)}
          alt=""
          width={96}
          height={96}
          className={`h-24 w-24 shrink-0 rounded-md object-cover ${orderable ? '' : 'grayscale'}`}
        />
      )}
      <div className="min-w-0 flex-1">
        <h3 id={headingId} className="font-medium">{name}</h3>
        {description && <p className="mt-1 line-clamp-2 text-sm text-neutral-600">{description}</p>}
        <div className="mt-2 flex items-center gap-3">
          <p className="whitespace-nowrap font-medium">{formatTaka(item.price)}</p>
          {orderable ? (
            <button
              type="button"
              disabled={!canOrder}
              onClick={(event) => onOpen(event.currentTarget)}
              aria-label={t.addDish(name)}
              className="btn-secondary ml-auto"
            >
              {t.add}
            </button>
          ) : (
            <p className="ml-auto rounded-full bg-neutral-500/15 px-2 py-0.5 text-sm font-medium">{t.unavailableToday}</p>
          )}
        </div>
      </div>
    </article>
  )
}
