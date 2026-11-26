'use client'

import { useActionState } from 'react'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import { setDishAvailability } from './actions'

export type SoldOutDish = { id: string; name_en: string; available: boolean }

/** Today's availability, for the kitchen. Customers cannot order a sold-out dish. */
export function SoldOutList({ dishes }: { dishes: SoldOutDish[] }) {
  return (
    <section aria-label="Sold out today" className="max-w-2xl space-y-3">
      <h2 className="text-lg font-semibold">Sold out today</h2>
      <p className="text-sm text-neutral-600">Customers can&apos;t order a sold-out dish until you mark it in stock again.</p>
      {dishes.length === 0 ? (
        <p className="text-neutral-600">No dishes on the menu yet.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {dishes.map((dish) => (
            <DishToggle key={dish.id} dish={dish} />
          ))}
        </ul>
      )}
    </section>
  )
}

function DishToggle({ dish }: { dish: SoldOutDish }) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    setDishAvailability.bind(null, dish.id, !dish.available),
    {},
  )
  const label = dish.available ? 'Mark sold out' : 'Mark in stock'
  return (
    <li className="flex flex-wrap items-center gap-3 px-3 py-2">
      <span className="font-medium">{dish.name_en}</span>
      <span className={`text-sm ${dish.available ? 'text-green-700' : 'font-medium text-red-700'}`}>
        {dish.available ? 'Available' : 'Sold out'}
      </span>
      <form action={action} className="ml-auto">
        <button disabled={pending} aria-label={`${label}: ${dish.name_en}`} className="btn-secondary">
          {label}
        </button>
      </form>
      <FormMessage state={state} />
    </li>
  )
}
