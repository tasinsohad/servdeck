import { appUseRows } from '@/lib/admin/app-use'
import type { AppUse } from '@/lib/admin/subscription-schemas'

export function AppUseSection({ use }: { use: AppUse }) {
  const rows = appUseRows(use)
  return (
    <section aria-label="Use of the app" className="card p-4 shadow-sm sm:p-6">
      <div className="border-b border-line pb-3">
        <h2 className="text-base font-semibold text-ink">Use of the app</h2>
        <p className="mt-0.5 text-sm text-muted">How actively the restaurant used Servdeck in this period.</p>
      </div>
      <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((row) => (
          <div key={row.label}>
            <dt className="text-xs font-semibold uppercase tracking-wider text-neutral-600">{row.label}</dt>
            <dd className="mt-0.5 text-lg font-semibold tabular-nums text-ink">{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
