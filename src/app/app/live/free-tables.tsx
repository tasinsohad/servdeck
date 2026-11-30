'use client'

import { useT } from '@/components/staff-text'
import { useTakeOrder } from './take-order'

/** Active tables with no open tab: Take order opens one (place_staff_order joins or opens the table's tab). */
export function FreeTables({ tables }: { tables: { id: string; label: string }[] }) {
  const t = useT()
  const openTakeOrder = useTakeOrder()
  if (tables.length === 0) return null
  return (
    <section aria-label={t.takeOrder.freeTables} className="space-y-2">
      <h2 className="text-sm font-bold uppercase tracking-wide text-ink">{t.takeOrder.freeTables}</h2>
      <p className="text-sm text-muted">{t.takeOrder.freeTablesHint}</p>
      <ul className="flex flex-wrap gap-2">
        {tables.map((table) => {
          const name = t.common.table(table.label)
          return (
            <li key={table.id}>
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={t.takeOrder.takeOrderFor(name)}
                disabled={!openTakeOrder}
                onClick={(event) => openTakeOrder?.({ target: { kind: 'table', tableId: table.id }, name }, event.currentTarget)}
                className="inline-flex min-h-11 min-w-14 items-center justify-center rounded-lg border border-line bg-white px-3 text-sm font-bold text-ink hover:bg-mist"
              >
                {table.label}
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
