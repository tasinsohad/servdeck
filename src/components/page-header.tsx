import type { ReactNode } from 'react'

/**
 * The page header every setup and admin page opens with: a small uppercase eyebrow, the title, a one-line
 * description in slate, and the primary and secondary actions on the right.
 */
export function PageHeader({
  eyebrow,
  title,
  titleId,
  description,
  actions,
  lead,
}: {
  eyebrow: string
  title: string
  titleId?: string
  description?: ReactNode
  actions?: ReactNode
  /** Sits left of the title block (a logo, say). */
  lead?: ReactNode
}) {
  return (
    <header className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
      <div className="flex min-w-0 items-center gap-3">
        {lead}
        <div className="min-w-0">
          <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-neutral-600">{eyebrow}</p>
          <h1 id={titleId} className="page-title">{title}</h1>
          {description && <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 md:justify-end">{actions}</div>}
    </header>
  )
}

/** A card with a title row and optional help text, for form sections. Pass `id` to name it for the page's headings. */
export function SectionCard({
  title,
  help,
  aside,
  children,
  id,
  className = '',
  label,
}: {
  title: string
  help?: ReactNode
  aside?: ReactNode
  children: ReactNode
  id?: string
  className?: string
  label?: string
}) {
  return (
    <section aria-label={label} aria-labelledby={label ? undefined : id} className={`card ${className}`}>
      <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <h2 id={id} className="text-base font-semibold text-ink">{title}</h2>
          {help && <p className="mt-0.5 text-sm text-muted">{help}</p>}
        </div>
        {aside}
      </div>
      <div className="space-y-4 p-4 sm:p-6">{children}</div>
    </section>
  )
}

/** The empty state inside a card: an icon tile, one sentence and, optionally, the page's create action. */
export function EmptyState({ icon, children, action }: { icon: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
      <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-lg bg-mist text-muted">
        {icon}
      </span>
      <p className="max-w-sm text-sm text-neutral-600">{children}</p>
      {action}
    </div>
  )
}
