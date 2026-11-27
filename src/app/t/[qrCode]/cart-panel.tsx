'use client'

import { useEffect, useRef } from 'react'
import { useModalDialog } from '@/components/use-modal-dialog'
import type { OrderFailure } from './use-place-order'
import { dictionaries, localized, type Dictionary, type Lang } from '@/lib/i18n'
import { formatTaka } from '@/lib/money'
import { MAX_QTY } from '@/lib/menu/pricing'
import type { PricedLine } from '@/lib/menu/cart'
import type { LineProblem, LineProblemReason } from '@/lib/orders/build'

type Props = {
  lang: Lang
  opener: HTMLElement | null
  lines: PricedLine[]
  total: number
  canOrder: boolean
  placing: boolean
  failure: OrderFailure | null
  problems: LineProblem[]
  onQty: (key: string, qty: number) => void
  onRemove: (key: string) => void
  onPlaceOrder: () => void
  onClose: () => void
}

function problemText(t: Dictionary, reason: LineProblemReason): string {
  switch (reason) {
    case 'gone':
      return t.lineGone
    case 'unavailable':
      return t.lineSoldOut
    case 'options':
      return t.lineOptionsChanged
    case 'quantity':
      return t.lineTooMany(MAX_QTY)
  }
}

function failureText(t: Dictionary, failure: OrderFailure): string {
  switch (failure) {
    case 'lines':
      return t.linesRejected
    case 'paused':
      return t.pausedBanner
    case 'inactive':
      return t.orderInactive
    case 'too_soon':
      return t.orderTooSoon
    case 'rate_limited':
      return t.orderRateLimited
    case 'network':
      return t.orderNetwork
    case 'invalid':
    case 'failed':
      return t.orderFailed
  }
}

export function CartPanel(props: Props) {
  const { lang, opener, lines, total, canOrder, placing, failure, problems, onQty, onRemove, onPlaceOrder, onClose } = props
  const t = dictionaries[lang]
  const modal = useModalDialog(onClose, opener)
  const closeRef = useRef<HTMLButtonElement>(null)
  const empty = lines.length === 0

  // Removing the last line unmounts the focused Remove button: keep focus inside the dialog.
  useEffect(() => {
    if (empty) closeRef.current?.focus()
  }, [empty])

  return (
    <dialog
      {...modal}
      aria-labelledby="cart-title"
      className="fixed inset-0 z-30 m-0 h-full max-h-none w-full max-w-none hidden items-end justify-center bg-black/40 p-0 backdrop:bg-transparent open:flex sm:items-center"
    >
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-ink shadow-lg sm:rounded-2xl">
        <div aria-hidden="true" className="mx-auto mb-3 h-1 w-10 rounded-full bg-line sm:hidden" />
        <div className="flex items-start gap-3">
          <h2 id="cart-title" className="flex-1 text-[17px] font-bold tracking-tight">{t.yourCart}</h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label={t.close} className="-mr-2 -mt-1 inline-flex h-11 w-11 items-center justify-center rounded-lg text-2xl leading-none text-neutral-600 hover:bg-mist">
            ×
          </button>
        </div>

        {empty ? (
          <p className="mt-4 text-neutral-600">{t.cartEmpty}</p>
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {lines.map((line) => {
              const name = localized(lang, line.item.nameEn, line.item.nameBn)
              const options = line.options.map((option) => localized(lang, option.nameEn, option.nameBn)).join(', ')
              const problem = problems.find((p) => p.key === line.key)
              return (
                <li key={line.key} aria-label={name} className="py-3">
                  <div className="flex gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-semibold">{name}</p>
                      {options && <p className="text-[12px] text-neutral-600">{options}</p>}
                      {line.note && <p className="text-[12px] text-neutral-600">{t.note(line.note)}</p>}
                    </div>
                    <p className="whitespace-nowrap text-[14px] font-bold tabular-nums">{formatTaka(line.lineTotal)}</p>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={t.decreaseItem(name)}
                      onClick={() => onQty(line.key, line.qty - 1)}
                      className="btn-secondary min-h-11 min-w-11 justify-center"
                    >
                      −
                    </button>
                    <span className="w-6 text-center font-semibold tabular-nums">{line.qty}</span>
                    <button
                      type="button"
                      aria-label={t.increaseItem(name)}
                      disabled={line.qty >= MAX_QTY}
                      onClick={() => onQty(line.key, line.qty + 1)}
                      className="btn-secondary min-h-11 min-w-11 justify-center"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      aria-label={t.removeItem(name)}
                      onClick={() => onRemove(line.key)}
                      className="ml-auto inline-flex min-h-11 items-center px-2 text-sm font-medium text-red-700 underline"
                    >
                      {t.remove}
                    </button>
                  </div>
                  {problem && <p className="mt-2 text-sm font-medium text-red-700">{problemText(t, problem.reason)}</p>}
                </li>
              )
            })}
          </ul>
        )}

        <div className="mt-4 flex items-center justify-between rounded-lg bg-mist px-3 py-3 text-[15px] font-bold">
          <span>{t.total}</span>
          <span className="whitespace-nowrap tabular-nums">{formatTaka(total)}</span>
        </div>
        {failure && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {failureText(t, failure)}
          </p>
        )}
        <button
          type="button"
          onClick={onPlaceOrder}
          disabled={!canOrder || placing || empty}
          className="btn-action mt-4 min-h-12 w-full justify-center"
        >
          {!canOrder ? t.orderingPaused : placing ? t.placingOrder : t.placeOrder}
        </button>
      </div>
    </dialog>
  )
}
