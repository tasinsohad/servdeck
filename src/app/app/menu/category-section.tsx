'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useActionState } from 'react'
import { deleteCategory, deleteDish, moveCategory, moveDish, setDishAvailable, updateCategory } from './actions'
import { UtensilsIcon } from '@/components/icons'
import { EmptyState } from '@/components/page-header'
import { Field } from '@/components/field'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import { formKey, type FormState } from '@/lib/forms'
import { formatTaka } from '@/lib/money'
import { publicImageUrl } from '@/lib/images'
import { choiceRule, describeOptions } from '@/lib/menu/summary'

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
  const [saveState, saveAction, saving] = useActionState<FormState, FormData>(
    updateCategory.bind(null, category.id),
    {},
  )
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
  const v = saveState.values
  const initial = { nameEn: category.name_en, nameBn: category.name_bn }

  return (
    <section aria-label={`Category ${category.name_en}`} className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-4 sm:px-6">
        <h2 className="mr-auto text-base font-semibold text-ink">{category.name_en}</h2>
        <span className="chip bg-mist text-neutral-600">
          {dishes.length} dish{dishes.length === 1 ? '' : 'es'}
        </span>
        <form action={upAction}>
          <button disabled={isFirst || movingUp} className="btn-secondary">Move up</button>
        </form>
        <form action={downAction}>
          <button disabled={isLast || movingDown} className="btn-secondary">Move down</button>
        </form>
        <form action={deleteAction}>
          <ConfirmSubmit message={`Delete the ${category.name_en} category?`} disabled={deleting} className="btn-danger">
            Delete category
          </ConfirmSubmit>
        </form>
      </div>
      <div className="space-y-2 border-b border-line bg-mist/50 px-4 py-4 sm:px-6">
        <FormMessage state={upState} />
        <FormMessage state={downState} />
        <FormMessage state={deleteState} />

        <form key={formKey(saveState, initial)} action={saveAction} className="flex flex-wrap items-end gap-3">
          <Field
            label="Name in English"
            name="nameEn"
            defaultValue={v?.nameEn ?? initial.nameEn}
            required
            className="input w-48"
          />
          <Field
            label="Name in Bangla (optional)"
            name="nameBn"
            lang="bn"
            defaultValue={v?.nameBn ?? initial.nameBn}
            className="input w-48"
          />
          <button disabled={saving} className="btn-secondary">Save category</button>
        </form>
        <FormMessage state={saveState} />
      </div>

      {dishes.length === 0 ? (
        <EmptyState icon={<UtensilsIcon className="h-5 w-5" />}>No dishes in this category yet.</EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-mist text-xs font-semibold uppercase tracking-wide text-neutral-600">
                <th className="px-4 py-3">Dish</th>
                <th className="px-4 py-3">Options</th>
                <th className="px-4 py-3">Price</th>
                <th className="px-4 py-3">Today</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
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

function DishRow({ dish, isFirst, isLast }: { dish: DishRowData; isFirst: boolean; isLast: boolean }) {
  const [availability, availabilityAction, togglingAvailability] = useActionState<FormState, FormData>(
    setDishAvailable.bind(null, dish.id, !dish.available),
    {},
  )
  const [up, upAction, movingUp] = useActionState<FormState, FormData>(moveDish.bind(null, dish.id, 'up'), {})
  const [down, downAction, movingDown] = useActionState<FormState, FormData>(moveDish.bind(null, dish.id, 'down'), {})
  const [removal, removeAction, removing] = useActionState<FormState, FormData>(deleteDish.bind(null, dish.id), {})
  const name = dish.name_en
  const availabilityLabel = dish.available ? 'Mark unavailable' : 'Mark available'
  return (
    <tr className="align-top transition-colors hover:bg-mist/60">
      <th scope="row" className="px-4 py-3 text-left font-medium text-ink">
        <span className="flex items-center gap-3">
          {dish.photo_path ? (
            <Image
              src={publicImageUrl(dish.photo_path)}
              alt=""
              width={40}
              height={40}
              className="h-10 w-10 shrink-0 rounded-md border border-line object-cover"
            />
          ) : (
            <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-mist text-sm font-semibold text-neutral-600">
              <UtensilsIcon className="h-4 w-4" />
            </span>
          )}
          {name}
        </span>
      </th>
      <td className="min-w-56 px-4 py-3">
        {dish.description_en && <p className="mb-1 line-clamp-1 max-w-xs text-xs text-neutral-600">{dish.description_en}</p>}
        <DishOptions dish={dish} />
        {dish.needsOptions && (
          <span
            className="chip mt-1 border border-amber-200 bg-amber-50 text-amber-800"
            title="A required option group has fewer options than it asks for, so customers can't order this dish."
          >
            Needs options
          </span>
        )}
      </td>
      <td className="whitespace-nowrap px-4 py-3 tabular-nums">{formatTaka(dish.price)}</td>
      <td className="px-4 py-3">
        <span className={`chip ${dish.available ? 'bg-brand-tint text-brand-strong' : 'bg-mist text-neutral-600'}`}>
          {dish.available ? 'Available today' : 'Unavailable today'}
        </span>
      </td>
      <td className="px-4 py-3">
        <div className="flex flex-wrap justify-end gap-2">
          <Link href={`/app/menu/items/${dish.id}`} aria-label={`Edit ${name}`} className="btn-secondary">
            Edit
          </Link>
          <form action={availabilityAction}>
            <button disabled={togglingAvailability} className="btn-secondary" aria-label={`${availabilityLabel}: ${name}`}>
              {availabilityLabel}
            </button>
          </form>
          <form action={upAction}>
            <button disabled={isFirst || movingUp} className="btn-secondary" aria-label={`Move up: ${name}`}>Move up</button>
          </form>
          <form action={downAction}>
            <button disabled={isLast || movingDown} className="btn-secondary" aria-label={`Move down: ${name}`}>Move down</button>
          </form>
          <form action={removeAction}>
            <ConfirmSubmit
              message={`Delete ${name}? Its options will be deleted too.`}
              disabled={removing}
              className="btn-danger"
              aria-label={`Delete ${name}`}
            >
              Delete
            </ConfirmSubmit>
          </form>
        </div>
        <div className="text-right">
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
  if (dish.groups.length === 0) {
    return (
      <Link
        href={`/app/menu/items/${dish.id}#options`}
        aria-label={`Add sizes or extras: ${dish.name_en}`}
        className="text-xs font-medium text-brand hover:underline">
        Add sizes or extras
      </Link>
    )
  }
  return (
    <ul className="space-y-1">
      {dish.groups.map((group) => (
        <li key={group.id} className="text-xs leading-relaxed">
          <span className="font-semibold text-neutral-700">{group.name_en}</span>
          <span className="text-neutral-500"> · {choiceRule(group.min_select, group.max_select)}</span>
          <span className="block text-neutral-600">{describeOptions(group.options)}</span>
        </li>
      ))}
    </ul>
  )
}
