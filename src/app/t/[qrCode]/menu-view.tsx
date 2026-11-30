'use client'

import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { useEffect, useState, type ReactNode } from 'react'
import { CartIcon, ChevronRightIcon } from '@/components/icons'
import { dictionaries, localized, type Lang } from '@/lib/i18n'
import { formatTaka } from '@/lib/money'
import { publicImageUrl } from '@/lib/images'
import { isOrderable } from '@/lib/menu/pricing'
import type { CustomerMenu, MenuItem } from '@/lib/menu/types'
import { CartPanel } from './cart-panel'
import { DishSheet } from './dish-sheet'
import { useCustomerLang } from './lang-context'
import { useCart } from './use-cart'
import { usePlaceOrder } from './use-place-order'
import { saveLastParcel } from '@/app/p/[code]/last-parcel-link'

export type MenuViewProps = {
  menu: CustomerMenu
  lang: Lang
  qrCode: string
  /** Rendered inside the sticky top block, above the category tabs. */
  header: ReactNode
  banner?: ReactNode
  topSlot?: ReactNode
  mode?: 'table' | 'takeaway'
}

const ADDED_MS = 3000

export function MenuView({ menu, lang: fallbackLang, qrCode, header, banner, topSlot, mode = 'table' }: MenuViewProps) {
  const lang = useCustomerLang()?.lang ?? fallbackLang
  const t = dictionaries[lang]
  const router = useRouter()
  const cartKey = mode === 'takeaway' ? `counter:${qrCode}` : qrCode
  const cart = useCart(cartKey, menu)
  const [openItemId, setOpenItemId] = useState<string | null>(null)
  const [cartOpen, setCartOpen] = useState(false)
  // iOS Safari does not focus buttons on tap, so remember what opened each dialog explicitly.
  const [opener, setOpener] = useState<HTMLElement | null>(null)
  // Bumped on every add; 0 = nothing to announce. Cleared again after 3 s.
  const [added, setAdded] = useState(0)
  const order = usePlaceOrder(qrCode, {
    mode,
    onPlaced: (outcome) => {
      cart.clear()
      if (mode === 'takeaway' && outcome.token && outcome.parcelNo !== undefined) {
        saveLastParcel(qrCode, { parcelNo: outcome.parcelNo, token: outcome.token })
        router.push(`/p/${qrCode}/${outcome.token}`)
      } else {
        router.push(`/t/${qrCode}/table`)
      }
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
  const [activeId, setActiveId] = useState<string | null>(categories[0]?.id ?? null)
  const openItem = categories.flatMap((category) => category.items).find((item) => item.id === openItemId)

  // Scroll-spy: the active tab is the first section that reaches the band just under the sticky top block.
  const categoryKey = categories.map((category) => category.id).join(',')
  useEffect(() => {
    const ids = categoryKey.split(',').filter(Boolean)
    const sections = ids.map((id) => document.getElementById(`category-${id}`)).filter((el): el is HTMLElement => el !== null)
    if (sections.length === 0 || typeof IntersectionObserver === 'undefined') return
    const visible = new Set<string>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.id.replace('category-', '')
          if (entry.isIntersecting) visible.add(id)
          else visible.delete(id)
        }
        const first = ids.find((id) => visible.has(id))
        if (first) setActiveId(first)
      },
      { rootMargin: '-170px 0px -55% 0px' },
    )
    sections.forEach((section) => observer.observe(section))
    return () => observer.disconnect()
  }, [categoryKey])

  return (
    <>
      <div className="sticky top-0 z-30 bg-white">
        {header}
        {categories.length > 0 && (
          <nav aria-label={t.sections} className="no-scrollbar flex overflow-x-auto border-b border-line bg-white px-4 text-[13px] font-semibold">
            {categories.map((category) => {
              const active = category.id === activeId
              return (
                <a
                  key={category.id}
                  href={`#category-${category.id}`}
                  aria-current={active ? 'true' : undefined}
                  onClick={() => setActiveId(category.id)}
                  className={`relative inline-flex min-h-11 shrink-0 items-center px-3 hover:text-ink focus-visible:text-ink ${active ? 'text-ink' : 'text-neutral-600'}`}
                >
                  {localized(lang, category.nameEn, category.nameBn)}
                  {active && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-ink" />}
                </a>
              )
            })}
          </nav>
        )}
      </div>
      {banner ??
        (menu.restaurant.orderingPaused ? (
          <p role="status" className="mx-4 mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {t.pausedBanner}
          </p>
        ) : null)}
      {topSlot}
      {cart.dropped > 0 && (
        <p role="status" className="mx-4 mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {t.cartChanged}
        </p>
      )}

      {categories.length === 0 ? (
        <p className="p-4 text-neutral-600">{t.emptyMenu}</p>
      ) : (
        <>
          {categories.map((category) => (
            <section
              key={category.id}
              id={`category-${category.id}`}
              aria-labelledby={`category-heading-${category.id}`}
              className="scroll-mt-44 px-4 pt-5"
            >
              <div className="mb-2.5 flex items-baseline justify-between">
                <h2 id={`category-heading-${category.id}`} className="text-[15px] font-bold tracking-tight text-ink">
                  {localized(lang, category.nameEn, category.nameBn)}
                </h2>
                <span className="text-[11px] font-medium text-neutral-600">{t.itemsCount(category.items.length)}</span>
              </div>
              <ul className="space-y-2.5">
                {category.items.map((item, itemIndex) => (
                  <li key={item.id}>
                    <DishCard
                      item={item}
                      lang={lang}
                      canOrder={canOrder}
                      priority={itemIndex < 4}
                      onOpen={(trigger) => {
                        setOpener(trigger)
                        setOpenItemId(item.id)
                      }}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}

      {/* A live region must exist before its text changes to be announced, so it is always rendered. */}
      <p role="status" className="pointer-events-none fixed inset-x-0 bottom-20 z-20 flex justify-center">
        {added > 0 && <span className="rounded-full bg-ink px-3 py-1 text-sm text-white shadow-lg">{t.added}</span>}
      </p>

      {cart.count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto flex max-w-lg items-center gap-3">
            <button
              type="button"
              className="flex min-h-12 w-full flex-row-reverse items-center justify-between rounded-xl bg-ink px-3 py-2 text-left font-semibold text-white shadow-lg"
              onClick={(event) => {
                setOpener(event.currentTarget)
                setCartOpen(true)
                setAdded(0)
              }}
            >
              {/* DOM order is "View cart · N items · ৳ X" (its text and name); the row is reversed so the count sits left. */}
              <span className="flex items-center gap-1 text-sm">
                {t.viewCartWord}
                <ChevronRightIcon className="h-4 w-4" />
              </span>
              <span className="inline-block w-0 overflow-hidden whitespace-pre">{' · '}</span>
              <span className="flex items-center gap-2.5 tabular-nums">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-white/10">
                  <CartIcon className="h-4 w-4" />
                </span>
                {t.itemsCount(cart.count)} · {formatTaka(cart.total)}
              </span>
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
          mode={mode}
          onQty={(key, qty) => {
            order.reset()
            cart.setQty(key, qty)
          }}
          onRemove={(key) => {
            order.reset()
            cart.remove(key)
          }}
          onPlaceOrder={(customer) => void order.submit(cart.cart, customer)}
          onClose={() => {
            order.reset()
            setCartOpen(false)
          }}
        />
      )}
    </>
  )
}

type DishCardProps = {
  item: MenuItem
  lang: Lang
  canOrder: boolean
  priority?: boolean
  onOpen: (trigger: HTMLElement) => void
}

function DishCard({ item, lang, canOrder, priority = false, onOpen }: DishCardProps) {
  const t = dictionaries[lang]
  const name = localized(lang, item.nameEn, item.nameBn)
  const description = localized(lang, item.descriptionEn, item.descriptionBn)
  const orderable = isOrderable(item)
  const hasOptions = item.groups.some((group) => group.options.length > 0)
  const headingId = `dish-${item.id}`
  return (
    <article
      aria-labelledby={headingId}
      className={`card flex items-center gap-3 p-3 shadow-xs ${orderable ? '' : 'bg-white/70'}`}
    >
      {item.photoPath ? (
        <Image
          src={publicImageUrl(item.photoPath)}
          alt=""
          width={88}
          height={88}
          sizes="88px"
          priority={priority}
          className={`order-last h-22 w-22 shrink-0 rounded-lg border border-line object-cover ${orderable ? '' : 'grayscale'}`}
        />
      ) : (
        <div
          aria-hidden="true"
          className={`order-last grid h-22 w-22 shrink-0 place-items-center rounded-lg border border-line bg-mist text-2xl font-semibold ${orderable ? 'text-neutral-500' : 'text-neutral-400 grayscale'}`}
        >
          {Array.from(name.trim())[0]?.toUpperCase()}
        </div>
      )}
      <div className="min-w-0 flex-1 pr-1">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <h3
            id={headingId}
            className={`text-[14px] font-semibold leading-snug ${orderable ? 'text-ink' : 'text-neutral-500 line-through'}`}
          >
            {name}
          </h3>
          {orderable && hasOptions && (
            <span className="rounded border border-line bg-mist px-1.5 text-[10px] font-medium leading-4 text-neutral-600">{t.optionsChip}</span>
          )}
          {!orderable && <span className="chip border border-amber-200 bg-amber-50 text-[10px] text-amber-800">{t.unavailableToday}</span>}
        </div>
        {description && (
          <p className={`mt-0.5 line-clamp-1 text-[12px] leading-relaxed ${orderable ? 'text-neutral-600' : 'text-neutral-500'}`}>
            {description}
          </p>
        )}
        <div className="mt-2.5 flex items-center justify-between gap-3">
          <p className={`whitespace-nowrap text-[14px] font-bold tabular-nums ${orderable ? 'text-ink' : 'text-neutral-500'}`}>
            {formatTaka(item.price)}
          </p>
          {orderable ? (
            <button
              type="button"
              disabled={!canOrder}
              onClick={(event) => onOpen(event.currentTarget)}
              aria-label={t.addDish(name)}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded border border-brand bg-white px-3 text-[12px] font-semibold text-brand hover:bg-brand-tint active:bg-emerald-100 disabled:opacity-50"
            >
              + {t.add}
            </button>
          ) : (
            <button
              type="button"
              disabled
              className="inline-flex min-h-11 items-center justify-center rounded border border-line bg-mist px-3 text-[12px] font-semibold text-neutral-600"
            >
              {t.unavailable}
            </button>
          )}
        </div>
      </div>
    </article>
  )
}
