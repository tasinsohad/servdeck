import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'
import { parseId } from '@/lib/actions'
import { requireStaff } from '@/lib/auth/staff'
import { staffText } from '@/lib/i18n/staff'
import { translateMessage } from '@/lib/i18n/staff/messages'
import { countDishes, reviewDraftSchema } from '@/lib/menu-import/draft'
import { withDefaultTargets } from '@/lib/menu-import/edit'
import {
  DRAFT_UNREADABLE_CARD,
  addedMessage,
  importErrorMessage,
  isWorking,
} from '@/lib/menu-import/status'
import { createClient } from '@/lib/supabase/server'
import { AlertIcon, CheckIcon, InfoIcon } from '@/components/icons'
import { PageHeader } from '@/components/page-header'
import { DiscardImport } from './discard-import'
import { ImportProgress } from './import-progress'
import { ReviewEditor } from './review-editor'

/** A finished import's one-line outcome with its next step (and, for a draft that can't be opened, Discard). */
function Outcome({
  icon,
  tone,
  text,
  href,
  action,
  extra,
}: {
  icon: ReactNode
  tone: string
  text: string
  href: string
  action: string
  extra?: ReactNode
}) {
  return (
    <div className="card flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-6">
      <span aria-hidden className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${tone}`}>
        {icon}
      </span>
      <p className="flex-1 text-base font-semibold text-ink">{text}</p>
      <div className="flex flex-wrap items-start gap-2">
        {extra}
        <Link href={href} className="btn-action min-h-11">
          {action}
        </Link>
      </div>
    </div>
  )
}

type Params = Promise<{ id: string }>
type Search = Promise<{ photosMissed?: string }>
type PageProps = { params: Params; searchParams: Search }

export default async function MenuImportStatusPage({ params, searchParams }: PageProps) {
  const staff = await requireStaff(['manager'])
  const t = staffText(staff.lang)
  const say = (text: string) => translateMessage(staff.lang, text)
  const BACK = (
    <Link href="/app/menu" className="btn-secondary min-h-10">
      {t.menu.backToMenu}
    </Link>
  )
  const id = parseId((await params).id)
  const photosMissed = Math.min(500, Math.max(0, Number.parseInt((await searchParams).photosMissed ?? '', 10) || 0))
  if (!id) notFound()

  const supabase = await createClient()
  // The restaurant's categories too, in parallel: a new section merges into one with the same English name.
  const [found, categories] = await Promise.all([
    supabase
      .from('menu_imports')
      .select('id, status, result, error, dishes_added, image_paths')
      .eq('id', id)
      .eq('restaurant_id', staff.restaurantId)
      .maybeSingle(),
    supabase
      .from('menu_categories')
      .select('id, name_en')
      .eq('restaurant_id', staff.restaurantId)
      .order('sort')
      .order('created_at')
      .order('id'),
  ])
  if (found.error) throw found.error
  if (categories.error) throw categories.error
  const record = found.data
  if (!record) notFound()

  if (isWorking(record.status)) {
    return (
      <section className="max-w-3xl space-y-6">
        <PageHeader eyebrow={t.menu.setupMenu} title={t.menu.importFromPhoto} actions={BACK} />
        <ImportProgress importId={record.id} photos={record.image_paths.length} />
      </section>
    )
  }

  if (record.status === 'applied' || record.status === 'discarded') {
    const applied = record.status === 'applied'
    return (
      <section className="max-w-3xl space-y-6">
        <PageHeader eyebrow={t.menu.setupMenu} title={t.menu.importFromPhoto} actions={BACK} />
        <Outcome
          icon={applied ? <CheckIcon className="h-5 w-5" /> : <InfoIcon className="h-5 w-5" />}
          tone={applied ? 'bg-brand-tint text-brand-strong' : 'bg-mist text-muted'}
          text={applied ? say(addedMessage(record.dishes_added ?? 0)) : t.import.wasDiscarded}
          href={applied ? '/app/menu' : '/app/menu/import'}
          action={applied ? t.import.openTheMenu : t.import.importAnother}
        />
        {applied && photosMissed > 0 && (
          <p role="alert" className="card border-amber-200 bg-amber-50 p-4 text-sm font-medium text-amber-800">
            {t.import.photosMissed(photosMissed)}
          </p>
        )}
      </section>
    )
  }

  const draft = record.status === 'ready' ? reviewDraftSchema.safeParse(record.result) : null
  if (!draft?.success) {
    // A ready draft the review screen can't open can still be discarded, so it doesn't linger.
    const unreadable = record.status === 'ready'
    return (
      <section className="max-w-3xl space-y-6">
        <PageHeader eyebrow={t.menu.setupMenu} title={t.menu.importFromPhoto} actions={BACK} />
        <Outcome
          icon={<AlertIcon className="h-5 w-5" />}
          tone="bg-red-50 text-red-700"
          text={say(unreadable ? DRAFT_UNREADABLE_CARD : importErrorMessage(record.error))}
          href="/app/menu/import"
          action={t.common.tryAgain}
          extra={unreadable ? <DiscardImport importId={record.id} /> : undefined}
        />
      </section>
    )
  }

  const existing = categories.data.map((category) => ({ id: category.id, nameEn: category.name_en }))
  return (
    <section className="max-w-4xl space-y-6">
      <PageHeader
        eyebrow={t.menu.setupMenu}
        title={t.import.checkYourMenu}
        description={t.import.checkDescription(countDishes(draft.data), draft.data.categories.length)}
        actions={BACK}
      />
      {draft.data.notes.length > 0 && (
        <section aria-label={t.import.readerNotes} className="card flex gap-3 p-4 sm:p-6">
          <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-mist text-muted">
            <InfoIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-ink">{t.import.readerNotes}</h2>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-neutral-700">
              {draft.data.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </div>
        </section>
      )}
      <ReviewEditor importId={record.id} initial={withDefaultTargets(draft.data, existing)} categories={existing} />
    </section>
  )
}
