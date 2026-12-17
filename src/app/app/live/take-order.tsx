'use client'

import { useRouter } from 'next/navigation'
import { createContext, useCallback, useContext, useEffect, useState, useTransition, type ReactNode } from 'react'
import { DialogBody, DialogFooter, FormDialog } from '@/components/form-dialog'
import { MinusIcon, PlusIcon } from '@/components/icons'
import { useMessage, useStaffLang, useT } from '@/components/staff-text'
import { GENERIC_ERROR } from '@/lib/actions'
import { localized } from '@/lib/i18n'
import type { StaffText } from '@/lib/i18n/staff'
import { formatTaka } from '@/lib/money'
import { MAX_QTY, isOrderable } from '@/lib/menu/pricing'
import { addLine, emptyCart, reconcileCart, removeLine, serializeCart, setLineQty, type Cart } from '@/lib/menu/cart'
import type { CustomerMenu, MenuItem } from '@/lib/menu/types'
import type { LineProblem, LineProblemReason } from '@/lib/orders/build'
import { newRequestId, requestIdFor, type PendingRequest } from '@/lib/orders/request'
import type { StaffOrderTarget } from '@/lib/orders/staff-order'
import { loadStaffMenu, placeStaffOrder } from '../orders/staff-order-actions'
import { StaffDishForm } from './staff-dish-form'
import { banglaEnabled } from '@/lib/languages'

/** What Take order opens: where the order goes, and the name shown in the panel's title. */
export type TakeOrderRequest = { target: StaffOrderTarget; name: string }
type OpenTakeOrder = (request: TakeOrderRequest, opener: HTMLElement) => void

const TakeOrderContext = createContext<OpenTakeOrder | null>(null)

/** Opens the staff menu picker (null outside a TakeOrderHost). */
export function useTakeOrder(): OpenTakeOrder | null {
  return useContext(TakeOrderContext)
}

/** Holds the open picker above the cards, so a Live update re-rendering the cards does not close it. */
export function TakeOrderHost({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<{ request: TakeOrderRequest; opener: HTMLElement } | null>(null)
  const openTakeOrder = useCallback<OpenTakeOrder>((request, opener) => setOpen({ request, opener }), [])
  return (
    <TakeOrderContext.Provider value={openTakeOrder}>
      {children}
      {open && <TakeOrderPanel request={open.request} opener={open.opener} onClose={() => setOpen(null)} />}
    </TakeOrderContext.Provider>
  )
}

function problemText(t: StaffText, reason: LineProblemReason): string {
  switch (reason) {
    case 'gone':
      return t.takeOrder.lineGone
    case 'unavailable':
      return t.takeOrder.lineSoldOut
    case 'options':
      return t.takeOrder.lineOptionsChanged
    case 'quantity':
      return t.takeOrder.lineTooMany(MAX_QTY)
  }
}

/**
 * The staff menu picker: the menu with both names (sold-out dishes shown, not addable), a dish's options, the cart
 * and Place order. The cart lives only in this panel. One request id per cart: a repeated tap (or a retry after a lost
 * response) returns the same order.
 */
function TakeOrderPanel({ request, opener, onClose }: { request: TakeOrderRequest; opener: HTMLElement; onClose: () => void }) {
  const t = useT()
  const lang = useStaffLang()
  const message = useMessage()
  const router = useRouter()
  const [menu, setMenu] = useState<CustomerMenu | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [cart, setCart] = useState<Cart>(() => emptyCart())
  const [dish, setDish] = useState<MenuItem | null>(null)
  const [pending, setPending] = useState<PendingRequest | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [problems, setProblems] = useState<LineProblem[]>([])
  const [placing, startPlacing] = useTransition()

  useEffect(() => {
    let cancelled = false
    loadStaffMenu().then(
      (result) => {
        if (cancelled) return
        if (result.ok) {
          setMenu(result.menu)
          setLoadError(null)
        } else {
          setLoadError(result.error)
        }
      },
      () => {
        if (!cancelled) setLoadError(GENERIC_ERROR)
      },
    )
    return () => {
      cancelled = true
    }
  }, [attempt])

  const priced = menu ? reconcileCart(cart, menu) : null
  const paused = menu?.restaurant.orderingPaused ?? false
  const lines = priced?.lines ?? []

  function change(update: (current: Cart) => Cart) {
    setError(null)
    setProblems([])
    setCart((current) => update(menu ? reconcileCart(current, menu).cart : current))
  }

  function place() {
    if (!priced || priced.lines.length === 0) return
    const next = requestIdFor(pending ? JSON.stringify(pending) : null, serializeCart(priced.cart), newRequestId)
    setPending(next)
    setError(null)
    startPlacing(async () => {
      try {
        const result = await placeStaffOrder({ requestId: next.requestId, target: request.target, lines: priced.cart.lines })
        if (result.ok) {
          onClose()
          router.refresh()
          return
        }
        setError(result.error)
        setProblems(result.problems ?? [])
      } catch {
        // The order may or may not have gone through: a retry sends the same request id, so it can't be placed twice.
        setError(GENERIC_ERROR)
      }
    })
  }

  return (
    <FormDialog title={t.takeOrder.panelTitle(request.name)} description={t.takeOrder.panelHint} variant="panel" onClose={onClose} opener={opener}>
      {dish ? (
        <StaffDishForm
          key={dish.id}
          item={dish}
          onAdd={(line) => {
            change((current) => addLine(current, line))
            setDish(null)
          }}
          onBack={() => setDish(null)}
        />
      ) : (
        <>
          <DialogBody>
            {!menu && !loadError && <p className="text-sm text-muted">{t.takeOrder.loadingMenu}</p>}
            {loadError && (
              <div className="space-y-2">
                <p role="alert" className="text-sm font-medium text-red-700">
                  {message(loadError)}
                </p>
                <button type="button" onClick={() => setAttempt(attempt + 1)} className="btn-secondary min-h-10">
                  {t.common.tryAgain}
                </button>
              </div>
            )}
            {paused && (
              <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                {t.takeOrder.paused}
              </p>
            )}
            {menu && <MenuList menu={menu} canOrder={!paused} onPick={setDish} />}
            {menu && (
              <section aria-label={t.takeOrder.thisOrder} className="space-y-2">
                <h3 className="text-sm font-bold uppercase tracking-wide text-ink">{t.takeOrder.thisOrder}</h3>
                {lines.length === 0 ? (
                  <p className="text-sm text-muted">{t.takeOrder.noDishesYet}</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {lines.map((line) => {
                      const name = localized(lang, line.item.nameEn, line.item.nameBn)
                      const problem = problems.find((candidate) => candidate.key === line.key)
                      return (
                        <li key={line.key} aria-label={name} className="space-y-1 py-2">
                          <div className="flex gap-3 text-sm">
                            <span className="min-w-0 flex-1">
                              <span className="font-semibold text-ink">{name}</span>
                              {line.options.length > 0 && (
                                <span className="block text-neutral-500">
                                  {line.options.map((option) => localized(lang, option.nameEn, option.nameBn)).join(' • ')}
                                </span>
                              )}
                              {line.note && <span className="block text-neutral-500">{t.takeOrder.note(line.note)}</span>}
                            </span>
                            <span className="tabular-nums text-ink">{formatTaka(line.lineTotal)}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              aria-label={t.takeOrder.decreaseLine(name)}
                              onClick={() => change((current) => setLineQty(current, line.key, line.qty - 1))}
                              className="btn-secondary min-h-10 min-w-10 justify-center"
                            >
                              <MinusIcon />
                            </button>
                            <span className="w-6 text-center font-semibold tabular-nums">{line.qty}</span>
                            <button
                              type="button"
                              aria-label={t.takeOrder.increaseLine(name)}
                              disabled={line.qty >= MAX_QTY}
                              onClick={() => change((current) => setLineQty(current, line.key, line.qty + 1))}
                              className="btn-secondary min-h-10 min-w-10 justify-center"
                            >
                              <PlusIcon />
                            </button>
                            <button
                              type="button"
                              aria-label={t.takeOrder.removeLine(name)}
                              onClick={() => change((current) => removeLine(current, line.key))}
                              className="ml-auto inline-flex min-h-10 items-center px-2 text-sm font-medium text-red-700 underline"
                            >
                              {t.common.remove}
                            </button>
                          </div>
                          {problem && (
                            <p role="alert" className="text-sm font-medium text-red-700">
                              {problemText(t, problem.reason)}
                            </p>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            )}
          </DialogBody>
          <DialogFooter
            message={
              <div className="space-y-1">
                {error && (
                  <p role="alert" className="text-sm font-medium text-red-700">
                    {message(error)}
                  </p>
                )}
                <p className="flex justify-between text-sm font-semibold tabular-nums text-ink">
                  <span>{t.takeOrder.total}</span>
                  <span>{formatTaka(priced?.total ?? 0)}</span>
                </p>
              </div>
            }
          >
            <button type="button" onClick={onClose} className="btn-secondary min-h-11">
              {t.common.cancel}
            </button>
            <button type="button" onClick={place} disabled={lines.length === 0 || paused || placing} className="btn min-h-11">
              {placing ? t.takeOrder.placing : t.takeOrder.placeOrder}
            </button>
          </DialogFooter>
        </>
      )}
    </FormDialog>
  )
}

/** Every category and dish, both names; sold-out dishes are shown but can't be added. */
function MenuList({ menu, canOrder, onPick }: { menu: CustomerMenu; canOrder: boolean; onPick: (item: MenuItem) => void }) {
  const t = useT()
  const categories = menu.categories.filter((category) => category.items.length > 0)
  if (categories.length === 0) return <p className="text-sm text-muted">{t.takeOrder.emptyMenu}</p>
  return (
    <div className="space-y-4">
      {categories.map((category) => (
        <section key={category.id} aria-label={category.nameEn} className="space-y-2">
          <h3 className="text-sm font-bold uppercase tracking-wide text-ink">
            {category.nameEn}
            {banglaEnabled() && category.nameBn && (
              <span lang="bn" className="ml-2 font-semibold normal-case text-neutral-600">
                {category.nameBn}
              </span>
            )}
          </h3>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {category.items.map((item) => {
              const orderable = isOrderable(item)
              return (
                <li key={item.id} className="flex items-center gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm font-semibold ${orderable ? 'text-ink' : 'text-neutral-500 line-through'}`}>
                      {item.nameEn}
                    </span>
                    {banglaEnabled() && item.nameBn && (
                      <span lang="bn" className="block text-sm text-neutral-600">
                        {item.nameBn}
                      </span>
                    )}
                  </span>
                  <span className="text-sm tabular-nums text-ink">{formatTaka(item.price)}</span>
                  {orderable ? (
                    <button
                      type="button"
                      disabled={!canOrder}
                      aria-label={t.takeOrder.addDish(item.nameEn)}
                      onClick={() => onPick(item)}
                      className="btn-secondary min-h-10"
                    >
                      <PlusIcon className="h-4 w-4" />
                      {t.takeOrder.add}
                    </button>
                  ) : (
                    <span className="chip bg-amber-50 text-amber-800">{t.takeOrder.soldOut}</span>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
