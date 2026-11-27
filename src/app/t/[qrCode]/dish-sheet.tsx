'use client'

import { useState } from 'react'
import { useModalDialog } from '@/components/use-modal-dialog'
import { dictionaries, localized, type Lang } from '@/lib/i18n'
import { formatTaka } from '@/lib/money'
import { MAX_QTY, lineTotal, validateSelection, type Selection, type SelectionError } from '@/lib/menu/pricing'
import { MAX_NOTE, type CartLine } from '@/lib/menu/cart'
import type { MenuItem, MenuOptionGroup } from '@/lib/menu/types'

type Props = { item: MenuItem; lang: Lang; opener: HTMLElement | null; onAdd: (line: CartLine) => void; onClose: () => void }

export function DishSheet({ item, lang, opener, onAdd, onClose }: Props) {
  const t = dictionaries[lang]
  const modal = useModalDialog(onClose, opener, { closeOnBackdrop: false })
  const [selection, setSelection] = useState<Selection>({})
  const [qty, setQty] = useState(1)
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<SelectionError[]>([])

  const name = localized(lang, item.nameEn, item.nameBn)
  const description = localized(lang, item.descriptionEn, item.descriptionBn)
  const chosenIds = item.groups.flatMap((group) => selection[group.id] ?? [])
  // A group the manager has not given options yet has nothing to choose (an empty required group makes
  // the dish unorderable, so it never opens here).
  const visibleGroups = item.groups.filter((group) => group.options.length > 0)
  const price = lineTotal(item, chosenIds, qty)

  function choose(group: MenuOptionGroup, optionId: string | null, checked: boolean) {
    setErrors([])
    setSelection((current) => {
      const picked = current[group.id] ?? []
      if (group.maxSelect === 1) return { ...current, [group.id]: optionId && checked ? [optionId] : [] }
      if (!optionId) return current
      return { ...current, [group.id]: checked ? [...picked, optionId] : picked.filter((id) => id !== optionId) }
    })
  }

  function errorFor(group: MenuOptionGroup, groupName: string): string | null {
    const error = errors.find((e) => e.groupId === group.id)
    if (!error) return null
    return error.reason === 'too_many'
      ? t.chooseAtMost(groupName, group.maxSelect)
      : t.chooseAtLeast(groupName, Math.max(1, group.minSelect))
  }

  function submit() {
    const result = validateSelection(item, selection)
    if (!result.ok) {
      setErrors(result.errors)
      return
    }
    onAdd({ itemId: item.id, optionIds: result.optionIds, qty, note })
  }

  return (
    <dialog
      {...modal}
      aria-labelledby="dish-sheet-title"
      className="fixed inset-0 z-30 m-0 h-full max-h-none w-full max-w-none hidden items-end justify-center bg-black/40 p-0 backdrop:bg-transparent open:flex sm:items-center"
    >
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-ink shadow-lg sm:rounded-2xl">
        <div aria-hidden="true" className="mx-auto mb-3 h-1 w-10 rounded-full bg-line sm:hidden" />
        <div className="flex items-start gap-3">
          <h2 id="dish-sheet-title" className="flex-1 text-[17px] font-bold leading-snug tracking-tight">{name}</h2>
          <button type="button" onClick={onClose} aria-label={t.close} className="-mr-2 -mt-1 inline-flex h-11 w-11 items-center justify-center rounded-lg text-2xl leading-none text-neutral-600 hover:bg-mist">
            ×
          </button>
        </div>
        {description && <p className="mt-0.5 text-[13px] leading-relaxed text-neutral-600">{description}</p>}

        <form
          className="mt-4 space-y-5"
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          {visibleGroups.map((group) => {
            const groupName = localized(lang, group.nameEn, group.nameBn)
            const picked = selection[group.id] ?? []
            const single = group.maxSelect === 1
            const error = errorFor(group, groupName)
            return (
              <fieldset key={group.id} className="space-y-1.5">
                <legend className="mb-1 text-[14px] font-semibold">
                  {groupName}{' '}
                  <span className="chip ml-1 border border-line bg-mist text-[10px] font-medium text-neutral-600">{t.groupRule(group.minSelect, group.maxSelect)}</span>
                </legend>
                {single && group.minSelect === 0 && (
                  <label className="flex min-h-11 items-center gap-2 rounded-lg border border-line px-3 text-[14px]">
                    <input
                      type="radio"
                      name={group.id}
                      checked={picked.length === 0}
                      onChange={() => choose(group, null, true)}
                    />
                    {t.none}
                  </label>
                )}
                {group.options.map((option) => {
                  const checked = picked.includes(option.id)
                  const full = !single && !checked && picked.length >= group.maxSelect
                  return (
                    <div key={option.id} className="flex items-center gap-2 rounded-lg border border-line px-3 text-[14px]">
                      <label className="flex min-h-11 flex-1 items-center gap-2">
                        <input
                          type={single ? 'radio' : 'checkbox'}
                          name={group.id}
                          checked={checked}
                          disabled={full}
                          onChange={(event) => choose(group, option.id, event.currentTarget.checked)}
                        />
                        {localized(lang, option.nameEn, option.nameBn)}
                      </label>
                      {option.priceDelta > 0 && (
                        <span className="whitespace-nowrap text-[13px] font-medium tabular-nums text-neutral-600">+{formatTaka(option.priceDelta)}</span>
                      )}
                    </div>
                  )
                })}
                {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
              </fieldset>
            )
          })}

          <div className="flex items-center gap-3">
            <span className="text-[14px] font-semibold">{t.quantity}</span>
            <button
              type="button"
              aria-label={t.decrease}
              disabled={qty <= 1}
              onClick={() => setQty((q) => q - 1)}
              className="btn-secondary min-h-11 min-w-11 justify-center"
            >
              −
            </button>
            <span className="w-8 text-center font-semibold tabular-nums">{qty}</span>
            <button
              type="button"
              aria-label={t.increase}
              disabled={qty >= MAX_QTY}
              onClick={() => setQty((q) => q + 1)}
              className="btn-secondary min-h-11 min-w-11 justify-center"
            >
              +
            </button>
          </div>

          <label className="block">
            <span className="mb-1 block text-[14px] font-semibold">{t.noteLabel}</span>
            <textarea
              value={note}
              onChange={(event) => setNote(event.currentTarget.value)}
              maxLength={MAX_NOTE}
              rows={2}
              placeholder={t.notePlaceholder}
              className="input"
            />
          </label>

          <button type="submit" className="btn-action min-h-12 w-full justify-center">
            {t.addToCart(formatTaka(price))}
          </button>
        </form>
      </div>
    </dialog>
  )
}
