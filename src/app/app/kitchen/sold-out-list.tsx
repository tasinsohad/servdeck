'use client'

import { useActionState } from 'react'
import { FormMessage } from '@/components/form-message'
import { useT } from '@/components/staff-text'
import type { FormState } from '@/lib/forms'
import { setDishAvailability } from './actions'

export type SoldOutDish = { id: string; name_en: string; available: boolean }

/** Today's availability, for the kitchen. Customers cannot order a sold-out dish. */
export function SoldOutList({ dishes }: { dishes: SoldOutDish[] }) {
  const t = useT()
  return (
    <section
      id="sold-out"
      aria-label={t.kitchen.soldOutToday}
      tabIndex={-1}
      className="max-w-2xl scroll-mt-4 space-y-3 rounded-xl border border-[#1F2937] bg-[#111827] p-5 focus:outline-none"
    >
      <h2 className="text-lg font-semibold text-slate-50">{t.kitchen.soldOutToday}</h2>
      <p className="text-sm text-slate-400">{t.kitchen.soldOutHelp}</p>
      {dishes.length === 0 ? (
        <p className="text-slate-400">{t.kitchen.noDishes}</p>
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
  const t = useT()
  const label = dish.available ? t.kitchen.markSoldOut : t.kitchen.markInStock
  const ariaLabel = dish.available ? t.kitchen.markSoldOutDish(dish.name_en) : t.kitchen.markInStockDish(dish.name_en)
  return (
    <li className="flex flex-wrap items-center gap-3 px-3 py-2">
      <span className="font-medium text-slate-100">{dish.name_en}</span>
      <span className={`text-sm ${dish.available ? 'text-emerald-400' : 'font-medium text-red-400'}`}>
        {dish.available ? t.kitchen.available : t.kitchen.soldOut}
      </span>
      <form action={action} className="ml-auto">
        <button
          disabled={pending}
          aria-label={ariaLabel}
          className="inline-flex min-h-10 items-center rounded-lg border border-slate-600 px-3 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800 disabled:opacity-50"
        >
          {label}
        </button>
      </form>
      <FormMessage state={state} />
    </li>
  )
}
