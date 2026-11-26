'use client'

import { useModalDialog } from './use-modal-dialog'
import { dictionaries, localized, type Lang } from '@/lib/i18n'
import { formatTaka } from '@/lib/money'
import { MAX_QTY } from '@/lib/menu/pricing'
import type { PricedLine } from '@/lib/menu/cart'

type Props = {
  lang: Lang
  opener: HTMLElement | null
  lines: PricedLine[]
  total: number
  onQty: (key: string, qty: number) => void
  onRemove: (key: string) => void
  onClose: () => void
}

export function CartPanel({ lang, opener, lines, total, onQty, onRemove, onClose }: Props) {
  const t = dictionaries[lang]
  const modal = useModalDialog(onClose, opener)
  return (
    <dialog
      {...modal}
      aria-labelledby="cart-title"
      className="fixed inset-0 z-30 m-0 h-full max-h-none w-full max-w-none hidden items-end justify-center bg-black/40 p-0 backdrop:bg-transparent open:flex sm:items-center"
    >
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-background p-4 text-foreground sm:rounded-2xl">
        <div className="flex items-start gap-3">
          <h2 id="cart-title" className="flex-1 text-xl font-semibold">{t.yourCart}</h2>
          <button type="button" onClick={onClose} aria-label={t.close} className="px-2 text-2xl leading-none">
            ×
          </button>
        </div>

        {lines.length === 0 ? (
          <p className="mt-4 text-neutral-600">{t.cartEmpty}</p>
        ) : (
          <ul className="mt-4 divide-y">
            {lines.map((line) => {
              const name = localized(lang, line.item.nameEn, line.item.nameBn)
              const options = line.options.map((option) => localized(lang, option.nameEn, option.nameBn)).join(', ')
              return (
                <li key={line.key} aria-label={name} className="py-3">
                  <div className="flex gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{name}</p>
                      {options && <p className="text-sm text-neutral-600">{options}</p>}
                      {line.note && <p className="text-sm text-neutral-600">{t.note(line.note)}</p>}
                    </div>
                    <p className="whitespace-nowrap font-medium">{formatTaka(line.lineTotal)}</p>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={t.decreaseItem(name)}
                      onClick={() => onQty(line.key, line.qty - 1)}
                      className="btn-secondary"
                    >
                      −
                    </button>
                    <span className="w-6 text-center">{line.qty}</span>
                    <button
                      type="button"
                      aria-label={t.increaseItem(name)}
                      disabled={line.qty >= MAX_QTY}
                      onClick={() => onQty(line.key, line.qty + 1)}
                      className="btn-secondary"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      aria-label={t.removeItem(name)}
                      onClick={() => onRemove(line.key)}
                      className="ml-auto text-sm underline"
                    >
                      {t.remove}
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        <div className="mt-4 flex items-center justify-between border-t pt-3 font-semibold">
          <span>{t.total}</span>
          <span className="whitespace-nowrap">{formatTaka(total)}</span>
        </div>
        {/* Plan 3 wires placeOrder; until then the button is visible but disabled. */}
        <button type="button" disabled className="btn mt-4 w-full justify-center">
          {t.orderingOpensSoon}
        </button>
      </div>
    </dialog>
  )
}
