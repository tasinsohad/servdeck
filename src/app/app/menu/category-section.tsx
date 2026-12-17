'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useActionState, useEffect, useRef } from 'react'
import { deleteCategory, deleteDish, moveCategory, moveDish, setDishAvailable, updateCategory } from './actions'
import { UtensilsIcon } from '@/components/icons'
import { EmptyState } from '@/components/page-header'
import { Field } from '@/components/field'
import { useT } from '@/components/staff-text'
import { CreateTrigger, DialogBody, DialogFooter, FormDialog, focusFirstField, useDialogTrigger } from '@/components/form-dialog'
import { MenuDivider, OverflowMenu, menuItemClass, menuItemDangerClass } from '@/components/overflow-menu'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import { formKey, type FormState } from '@/lib/forms'
import { formatTaka } from '@/lib/money'
import { publicImageUrl } from '@/lib/images'
import { choiceRule, describeOptions } from '@/lib/menu/summary'
import { banglaEnabled } from '@/lib/languages'

export type CategoryData = { id: string; name_en: string; name_bn: string }
export type DishOptionGroup = {
  id: string
  name_en: string
  min_select: number
  max_select: number
  options: { name_en: string; price_delta: number }[]
}
export type DishRowData = {
  id: string
  category_id: string
  name_en: string
  description_en: string
  photo_path: string | null
  price: number
  available: boolean
  groups: DishOptionGroup[]
  /** Available, yet customers can't order it: a required option group is short of options. */
  needsOptions: boolean
}

type Props = { category: CategoryData; dishes: DishRowData[]; isFirst: boolean; isLast: boolean }

export function CategorySection({ category, dishes, isFirst, isLast }: Props) {
  const t = useT()
  const [deleteState, deleteAction, deleting] = useActionState<FormState, FormData>(
    deleteCategory.bind(null, category.id),
    {},
  )
  const [upState, upAction, movingUp] = useActionState<FormState, FormData>(
    moveCategory.bind(null, category.id, 'up'),
    {},
  )
  const [downState, downAction, movingDown] = useActionState<FormState, FormData>(
    moveCategory.bind(null, category.id, 'down'),
    {},
  )
  const edit = useDialogTrigger()
  const hasMessage = [upState, downState, deleteState].some((state) => state.error || state.message)

  return (
    <section aria-label={t.menu.categoryN(category.name_en)} className="card overflow-hidden">
      <div className="flex items-center gap-2 border-b border-line px-4 py-4 sm:px-6">
        <div className="mr-auto min-w-0">
          <h2 className="break-words text-base font-semibold text-ink">{category.name_en}</h2>
          {banglaEnabled() && category.name_bn && (
            <p lang="bn" className="break-words text-sm text-muted">
              {category.name_bn}
            </p>
          )}
        </div>
        <span className="chip bg-mist text-neutral-600">
          {t.menu.dishCount(dishes.length)}
        </span>
        <CreateTrigger
          label={t.common.edit}
          ariaLabel={t.menu.editCategoryN(category.name_en)}
          variant="secondary"
          onOpen={edit.show}
        />
        <OverflowMenu label={t.menu.moreActionsFor(category.name_en)}>
          <form action={upAction}>
            <button disabled={isFirst || movingUp} className={menuItemClass}>{t.menu.moveUp}</button>
          </form>
          <form action={downAction}>
            <button disabled={isLast || movingDown} className={menuItemClass}>{t.menu.moveDown}</button>
          </form>
          <MenuDivider />
          <form action={deleteAction}>
            <ConfirmSubmit message={t.menu.deleteCategoryConfirm(category.name_en)} disabled={deleting} className={menuItemDangerClass}>
              {t.menu.deleteCategory}
            </ConfirmSubmit>
          </form>
        </OverflowMenu>
      </div>
      {hasMessage && (
        <div className="space-y-1 border-b border-line bg-mist/50 px-4 py-3 sm:px-6">
          <FormMessage state={upState} />
          <FormMessage state={downState} />
          <FormMessage state={deleteState} />
        </div>
      )}
      {edit.open && (
        <FormDialog title={t.menu.editCategory} onClose={edit.close} opener={edit.opener}>
          <EditCategoryForm category={category} onClose={edit.close} />
        </FormDialog>
      )}

      {dishes.length === 0 ? (
        <EmptyState icon={<UtensilsIcon className="h-5 w-5" />}>{t.menu.noDishesInCategory}</EmptyState>
      ) : (
        <div className="md:overflow-x-auto">
          <table className="block w-full text-left text-sm md:table">
            <thead className="hidden md:table-header-group">
              <tr className="bg-mist text-xs font-semibold uppercase tracking-wide text-neutral-600">
                <th className="px-4 py-3">{t.menu.colDish}</th>
                <th className="px-4 py-3">{t.menu.colOptions}</th>
                <th className="px-4 py-3">{t.menu.colPrice}</th>
                <th className="px-4 py-3">{t.menu.colToday}</th>
                <th className="px-4 py-3 text-right">{t.menu.colActions}</th>
              </tr>
            </thead>
            <tbody className="block divide-y divide-line md:table-row-group">
              {dishes.map((dish, index) => (
                <DishRow key={dish.id} dish={dish} isFirst={index === 0} isLast={index === dishes.length - 1} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function EditCategoryForm({ category, onClose }: { category: CategoryData; onClose: () => void }) {
  const t = useT()
  const [state, action, pending] = useActionState<FormState, FormData>(updateCategory.bind(null, category.id), {})
  const formRef = useRef<HTMLFormElement>(null)
  const v = state.values
  const initial = { nameEn: category.name_en, nameBn: category.name_bn }
  // A failed save keeps the form open on the first field so the manager can fix it.
  useEffect(() => {
    if (state.error) focusFirstField(formRef.current)
  }, [state])
  return (
    <form
      ref={formRef}
      key={formKey(state, initial)}
      action={action}
      aria-label={t.menu.editCategory}
      className="flex min-h-0 flex-1 flex-col"
    >
      <DialogBody>
        <Field label={t.menu.nameInEnglish} name="nameEn" defaultValue={v?.nameEn ?? initial.nameEn} required />
        <Field label={t.menu.nameInBangla} name="nameBn" lang="bn" defaultValue={v?.nameBn ?? initial.nameBn} />
      </DialogBody>
      <DialogFooter message={<FormMessage state={state} />}>
        <button type="button" onClick={onClose} className="btn-secondary min-h-10">
          {state.message ? t.menu.done : t.common.cancel}
        </button>
        <button disabled={pending} className="btn-action">{t.menu.saveCategory}</button>
      </DialogFooter>
    </form>
  )
}

function DishRow({ dish, isFirst, isLast }: { dish: DishRowData; isFirst: boolean; isLast: boolean }) {
  const t = useT()
  const [availability, availabilityAction, togglingAvailability] = useActionState<FormState, FormData>(
    setDishAvailable.bind(null, dish.id, !dish.available),
    {},
  )
  const [up, upAction, movingUp] = useActionState<FormState, FormData>(moveDish.bind(null, dish.id, 'up'), {})
  const [down, downAction, movingDown] = useActionState<FormState, FormData>(moveDish.bind(null, dish.id, 'down'), {})
  const [removal, removeAction, removing] = useActionState<FormState, FormData>(deleteDish.bind(null, dish.id), {})
  const name = dish.name_en
  const availabilityLabel = dish.available ? t.menu.markUnavailable : t.menu.markAvailable
  const availabilityAria = dish.available ? t.menu.markUnavailableDish(name) : t.menu.markAvailableDish(name)
  const cell = 'block px-0 py-1 md:table-cell md:px-4 md:py-3'
  return (
    <tr className="grid grid-cols-[1fr_auto] items-center gap-x-3 px-4 py-3 align-top transition-colors hover:bg-mist/60 md:table-row md:px-0 md:py-0">
      <th scope="row" className={`col-span-2 text-left font-medium text-ink ${cell}`}>
        <span className="flex items-center gap-3">
          {dish.photo_path ? (
            <Image
              src={publicImageUrl(dish.photo_path)}
              alt=""
              width={40}
              height={40}
              sizes="40px"
              className="h-10 w-10 shrink-0 rounded-md border border-line object-cover"
            />
          ) : (
            <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-mist text-sm font-semibold text-neutral-600">
              <UtensilsIcon className="h-4 w-4" />
            </span>
          )}
          <span className="min-w-0 break-words">{name}</span>
        </span>
      </th>
      <td className={`col-span-2 md:min-w-56 ${cell}`}>
        {dish.description_en && <p className="mb-1 line-clamp-1 max-w-xs text-xs text-neutral-600">{dish.description_en}</p>}
        <DishOptions dish={dish} />
        {dish.needsOptions && (
          <span
            className="chip mt-1 border border-amber-200 bg-amber-50 text-amber-800"
            title={t.menu.needsOptionsTitle}
          >
            {t.menu.needsOptions}
          </span>
        )}
      </td>
      <td className={`whitespace-nowrap tabular-nums ${cell}`}>{formatTaka(dish.price)}</td>
      <td className={`justify-self-end ${cell}`}>
        <span className={`chip ${dish.available ? 'bg-brand-tint text-brand-strong' : 'bg-mist text-neutral-600'}`}>
          {dish.available ? t.menu.availableToday : t.menu.unavailableToday}
        </span>
      </td>
      <td className={`col-span-2 ${cell}`}>
        <div className="flex flex-wrap items-center gap-2 md:justify-end">
          <Link href={`/app/menu/items/${dish.id}`} aria-label={t.menu.editDishN(name)} className="btn-secondary min-h-10">
            {t.common.edit}
          </Link>
          <form action={availabilityAction}>
            <button disabled={togglingAvailability} className="btn-secondary min-h-10" aria-label={availabilityAria}>
              {availabilityLabel}
            </button>
          </form>
          <OverflowMenu label={t.menu.moreActionsFor(name)}>
            <form action={upAction}>
              <button disabled={isFirst || movingUp} className={menuItemClass} aria-label={t.menu.moveUpDish(name)}>{t.menu.moveUp}</button>
            </form>
            <form action={downAction}>
              <button disabled={isLast || movingDown} className={menuItemClass} aria-label={t.menu.moveDownDish(name)}>{t.menu.moveDown}</button>
            </form>
            <MenuDivider />
            <form action={removeAction}>
              <ConfirmSubmit
                message={t.menu.deleteDishConfirm(name)}
                disabled={removing}
                className={menuItemDangerClass}
                aria-label={t.menu.deleteDishN(name)}
              >
                {t.common.delete}
              </ConfirmSubmit>
            </form>
          </OverflowMenu>
        </div>
        <div className="md:text-right">
          <FormMessage state={availability} />
          <FormMessage state={up} />
          <FormMessage state={down} />
          <FormMessage state={removal} />
        </div>
      </td>
    </tr>
  )
}

/** The dish's sizes, extras and other choices, so the manager sees the whole configuration at a glance. */
function DishOptions({ dish }: { dish: DishRowData }) {
  const t = useT()
  if (dish.groups.length === 0) {
    return (
      <Link
        href={`/app/menu/items/${dish.id}#options`}
        aria-label={t.menu.addSizesOrExtrasDish(dish.name_en)}
        className="text-xs font-medium text-brand hover:underline">
        {t.menu.addSizesOrExtras}
      </Link>
    )
  }
  return (
    <ul className="space-y-1">
      {dish.groups.map((group) => (
        <li key={group.id} className="text-xs leading-relaxed">
          <span className="font-semibold text-neutral-700">{group.name_en}</span>
          <span className="text-neutral-500"> · {choiceRule(t, group.min_select, group.max_select)}</span>
          <span className="block text-neutral-600">{describeOptions(t, group.options)}</span>
        </li>
      ))}
    </ul>
  )
}
