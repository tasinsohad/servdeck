'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { deleteCategory, deleteDish, moveCategory, moveDish, setDishAvailable, updateCategory } from './actions'
import { Field } from '@/components/field'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import { formKey, type FormState } from '@/lib/forms'
import { formatTaka } from '@/lib/money'

export type CategoryData = { id: string; name_en: string; name_bn: string }
export type DishRowData = { id: string; category_id: string; name_en: string; price: number; available: boolean }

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
  const v = saveState.values
  const initial = { nameEn: category.name_en, nameBn: category.name_bn }

  return (
    <section aria-label={`Category ${category.name_en}`} className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold">{category.name_en}</h2>
        <form action={moveCategory.bind(null, category.id, 'up')}>
          <button disabled={isFirst} className="btn-secondary">Move up</button>
        </form>
        <form action={moveCategory.bind(null, category.id, 'down')}>
          <button disabled={isLast} className="btn-secondary">Move down</button>
        </form>
        <form action={deleteAction}>
          <ConfirmSubmit message={`Delete the ${category.name_en} category?`} disabled={deleting} className="btn-secondary">
            Delete category
          </ConfirmSubmit>
        </form>
      </div>
      <FormMessage state={deleteState} />

      <form key={formKey(saveState, initial)} action={saveAction} className="flex flex-wrap items-end gap-3">
        <Field
          label="Name in English"
          name="nameEn"
          defaultValue={v?.nameEn ?? initial.nameEn}
          required
          className="w-48 rounded-md border border-neutral-300 px-3 py-2"
        />
        <Field
          label="Name in Bangla (optional)"
          name="nameBn"
          lang="bn"
          defaultValue={v?.nameBn ?? initial.nameBn}
          className="w-48 rounded-md border border-neutral-300 px-3 py-2"
        />
        <button disabled={saving} className="btn-secondary">Save category</button>
      </form>
      <FormMessage state={saveState} />

      {dishes.length === 0 ? (
        <p className="text-sm text-neutral-600">No dishes in this category yet.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2 pr-4">Dish</th>
              <th className="py-2 pr-4">Price</th>
              <th className="py-2 pr-4">Today</th>
              <th className="py-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {dishes.map((dish, index) => (
              <DishRow key={dish.id} dish={dish} isFirst={index === 0} isLast={index === dishes.length - 1} />
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

function DishRow({ dish, isFirst, isLast }: { dish: DishRowData; isFirst: boolean; isLast: boolean }) {
  const name = dish.name_en
  return (
    <tr className="border-b align-top">
      <th scope="row" className="py-2 pr-4 font-medium">{name}</th>
      <td className="whitespace-nowrap py-2 pr-4">{formatTaka(dish.price)}</td>
      <td className="py-2 pr-4">{dish.available ? 'Available today' : 'Unavailable today'}</td>
      <td className="py-2">
        <div className="flex flex-wrap gap-2">
          <Link href={`/app/menu/items/${dish.id}`} aria-label={`Edit ${name}`} className="btn-secondary">
            Edit
          </Link>
          <form action={setDishAvailable.bind(null, dish.id, !dish.available)}>
            <button className="btn-secondary" aria-label={`Mark ${name} ${dish.available ? 'unavailable' : 'available'}`}>
              {dish.available ? 'Mark unavailable' : 'Mark available'}
            </button>
          </form>
          <form action={moveDish.bind(null, dish.id, 'up')}>
            <button disabled={isFirst} className="btn-secondary" aria-label={`Move ${name} up`}>Up</button>
          </form>
          <form action={moveDish.bind(null, dish.id, 'down')}>
            <button disabled={isLast} className="btn-secondary" aria-label={`Move ${name} down`}>Down</button>
          </form>
          <form action={deleteDish.bind(null, dish.id)}>
            <ConfirmSubmit
              message={`Delete ${name}? Its options will be deleted too.`}
              className="btn-secondary"
              aria-label={`Delete ${name}`}
            >
              Delete
            </ConfirmSubmit>
          </form>
        </div>
      </td>
    </tr>
  )
}
