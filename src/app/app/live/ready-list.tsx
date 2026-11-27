import { CheckIcon } from '@/components/icons'
import type { OpenTab } from '@/lib/orders/schemas'
import { formatOrderNo } from '@/lib/orders/status'
import { markOrderServed } from '../orders/actions'
import { OrderActionButton } from '../orders/order-action-button'

/** Rounds the kitchen has finished, from the open tabs the page already loaded; "Served" takes them to the table. */
export function ReadyList({ tabs }: { tabs: OpenTab[] }) {
  const ready = tabs.flatMap((tab) =>
    tab.orders.filter((order) => order.status === 'ready').map((order) => ({ tab, order })),
  )
  if (ready.length === 0) return null
  return (
    <section aria-label="Ready to serve" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-ink">
          Ready to serve
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded bg-brand-strong px-1 text-xs font-bold text-white">
            {ready.length}
          </span>
        </h2>
        <span className="text-xs font-semibold text-brand-strong">Kitchen counter</span>
      </div>
      <ul className="grid gap-3 md:grid-cols-2">
        {ready.map(({ tab, order }) => (
          <li key={order.id} className="card space-y-3 p-3">
            <div className="flex items-start gap-3">
              <span className="flex h-12 w-14 shrink-0 flex-col items-center justify-center rounded-lg border border-emerald-200 bg-brand-tint leading-none text-brand-strong">
                <span className="mb-0.5 text-[10px] font-bold uppercase tracking-wide">Table</span>
                <span className="text-lg font-bold">{tab.tableLabel}</span>
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-ink">
                  <span>
                    Round {order.roundNo} · {formatOrderNo(order.orderNo)}
                  </span>
                  <span className="chip bg-brand-strong uppercase tracking-wide text-white">Ready</span>
                </p>
                <p className="mt-1 text-sm text-neutral-700">
                  {order.items
                    .map((item) => `${item.qty}× ${item.nameEn}${item.options.length ? ` (${item.options.map((o) => o.nameEn).join(', ')})` : ''}`)
                    .join(', ')}
                </p>
              </div>
            </div>
            <OrderActionButton
              action={markOrderServed.bind(null, order.id)}
              label="Served"
              className="btn-action min-h-11 w-full"
              formClassName="w-full"
              icon={<CheckIcon className="h-4 w-4" />}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}
