'use client'

import { useState } from 'react'
import { DialogBody, DialogFooter } from '@/components/form-dialog'
import { MinusIcon, PlusIcon } from '@/components/icons'
import { useStaffLang, useT } from '@/components/staff-text'
import { localized } from '@/lib/i18n'
import { formatTaka } from '@/lib/money'
import { MAX_QTY, lineTotal, validateSelection, type Selection, type SelectionError } from '@/lib/menu/pricing'
import { MAX_NOTE, type CartLine } from '@/lib/menu/cart'
import type { MenuItem, MenuOptionGroup } from '@/lib/menu/types'
import { banglaEnabled } from '@/lib/languages'

/** One dish in the staff picker: both names, its option groups with the guest menu's rules, quantity and a note. */
export function StaffDishForm({
  item,
  onAdd,
  onBack,
}: {
  item: MenuItem
  onAdd: (line: CartLine) => void
  onBack: () => void
}) {
  const t = useT()
  const lang = useStaffLang()
  const [selection, setSelection] = useState<Selection>({})
  const [qty, setQty] = useState(1)
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<SelectionError[]>([])
  const chosenIds = item.groups.flatMap((group) => selection[group.id] ?? [])
  const groups = item.groups.filter((group) => group.options.length > 0)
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

  function errorFor(group: MenuOptionGroup, name: string): string | null {
    const error = errors.find((candidate) => candidate.groupId === group.id)
    if (!error) return null
    return error.reason === 'too_many'
      ? t.takeOrder.chooseAtMost(name, group.maxSelect)
      : t.takeOrder.chooseAtLeast(name, Math.max(1, group.minSelect))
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
    <form
      aria-label={item.nameEn}
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <DialogBody>
        <div>
          <h3 className="text-base font-semibold text-ink">{item.nameEn}</h3>
          {banglaEnabled() && item.nameBn && (
            <p lang="bn" className="text-sm text-neutral-600">
              {item.nameBn}
            </p>
          )}
        </div>
        {groups.map((group) => {
          const name = localized(lang, group.nameEn, group.nameBn)
          const picked = selection[group.id] ?? []
          const single = group.maxSelect === 1
          const error = errorFor(group, name)
          return (
            <fieldset key={group.id} className="space-y-1.5">
              <legend className="mb-1 text-sm font-semibold text-ink">
                {name} <span className="chip ml-1 bg-mist text-xs text-neutral-600">{t.takeOrder.groupRule(group.minSelect, group.maxSelect)}</span>
              </legend>
              {single && group.minSelect === 0 && (
                <label className="flex min-h-11 items-center gap-2 rounded-lg border border-line px-3 text-sm">
                  <input type="radio" name={group.id} checked={picked.length === 0} onChange={() => choose(group, null, true)} />
                  {t.takeOrder.none}
                </label>
              )}
              {group.options.map((option) => {
                const checked = picked.includes(option.id)
                const full = !single && !checked && picked.length >= group.maxSelect
                return (
                  <label key={option.id} className="flex min-h-11 items-center gap-2 rounded-lg border border-line px-3 text-sm">
                    <input
                      type={single ? 'radio' : 'checkbox'}
                      name={group.id}
                      checked={checked}
                      disabled={full}
                      onChange={(event) => choose(group, option.id, event.currentTarget.checked)}
                    />
                    <span className="flex-1">{localized(lang, option.nameEn, option.nameBn)}</span>
                    {option.priceDelta > 0 && <span className="tabular-nums text-neutral-600">+{formatTaka(option.priceDelta)}</span>}
                  </label>
                )
              })}
              {error && (
                <p role="alert" className="text-sm font-medium text-red-700">
                  {error}
                </p>
              )}
            </fieldset>
          )
        })}
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-ink">{t.takeOrder.quantity}</span>
          <button
            type="button"
            aria-label={t.takeOrder.decrease}
            disabled={qty <= 1}
            onClick={() => setQty((current) => current - 1)}
            className="btn-secondary min-h-11 min-w-11 justify-center"
          >
            <MinusIcon />
          </button>
          <span className="w-8 text-center font-semibold tabular-nums">{qty}</span>
          <button
            type="button"
            aria-label={t.takeOrder.increase}
            disabled={qty >= MAX_QTY}
            onClick={() => setQty((current) => current + 1)}
            className="btn-secondary min-h-11 min-w-11 justify-center"
          >
            <PlusIcon />
          </button>
        </div>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-neutral-700">{t.takeOrder.noteLabel}</span>
          <textarea
            value={note}
            onChange={(event) => setNote(event.currentTarget.value)}
            maxLength={MAX_NOTE}
            rows={2}
            placeholder={t.takeOrder.notePlaceholder}
            className="input"
          />
        </label>
      </DialogBody>
      <DialogFooter>
        <button type="button" onClick={onBack} className="btn-secondary min-h-11">
          {t.takeOrder.back}
        </button>
        <button type="submit" className="btn min-h-11">
          {t.takeOrder.addToOrder(formatTaka(price))}
        </button>
      </DialogFooter>
    </form>
  )
}
