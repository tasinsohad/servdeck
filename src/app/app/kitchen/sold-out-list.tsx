'use client'

import { useActionState } from 'react'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import { setDishAvailability } from './actions'

export type SoldOutDish = { id: string; name_en: string; available: boolean }

/** Today's availability, for the kitchen. Customers cannot order a sold-out dish. */
export function SoldOutList({ dishes }: { dishes: SoldOutDish[] }) {
  return (
    <section
      id="sold-out"
      aria-label="Sold out today"
      tabIndex={-1}
      className="max-w-2xl scroll-mt-4 space-y-3 rounded-xl border border-[#1F2937] bg-[#111827] p-5 focus:outline-none"
    >
      <h2 className="text-lg font-semibold text-slate-50">Sold out today</h2>
      <p className="text-sm text-slate-400">
        Customers can&apos;t order a sold-out dish until you mark it in stock again.
      </p>
      {dishes.length === 0 ? (
        <p className="text-slate-400">No dishes on the menu yet.</p>
      ) : (
        <ul className="divide-y divide-[#1F2937] rounded-lg border border-[#1F2937]">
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
      <span className="font-medium text-slate-100">{dish.name_en}</span>
      <span className={`text-sm ${dish.available ? 'text-emerald-400' : 'font-medium text-red-400'}`}>
        {dish.available ? 'Available' : 'Sold out'}
      </span>
      <form action={action} className="ml-auto">
        <button
          disabled={pending}
          aria-label={`${label}: ${dish.name_en}`}
          className="inline-flex min-h-10 items-center rounded-lg border border-slate-600 px-3 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800 disabled:opacity-50"
        >
          {label}
        </button>
      </form>
      <FormMessage state={state} />
    </li>
  )
}
