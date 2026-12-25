import Link from 'next/link'
import { redirect } from 'next/navigation'
import { aiMode } from '@/lib/ai/config'
import { requireStaff } from '@/lib/auth/staff'
import { AI_IMPORT_DISABLED_MESSAGE, aiImportLimitMessage } from '@/lib/limits'
import { staffDateFormat, staffText } from '@/lib/i18n/staff'
import { translateMessage } from '@/lib/i18n/staff/messages'
import { AI_NOT_SET_UP, importQuotaSchema, statusTone } from '@/lib/menu-import/status'
import { createClient } from '@/lib/supabase/server'
import { CameraIcon, CheckIcon, InfoIcon, SparklesIcon } from '@/components/icons'
import { PageHeader } from '@/components/page-header'
import { UploadForm } from './upload-form'

// startMenuImport reads the menu with after(), which runs within this page's time limit: one reader request (timeout
// 270 s) fits in 300 s. On AWS Amplify it runs in a request of its own instead (src/lib/ai/start-import.ts).
export const maxDuration = 300

export default async function MenuImportPage() {
  const staff = await requireStaff(['manager'])
  const t = staffText(staff.lang)
  const started = staffDateFormat(staff.lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const steps = [
    { icon: CameraIcon, title: t.import.stepUploadTitle, text: t.import.stepUploadText },
    { icon: SparklesIcon, title: t.import.stepReadTitle, text: t.import.stepReadText },
    { icon: CheckIcon, title: t.import.stepCheckTitle, text: t.import.stepCheckText },
  ]
  const supabase = await createClient()
  const [quota, recent, mode] = await Promise.all([
    supabase.rpc('get_menu_import_quota', { p_restaurant_id: staff.restaurantId }),
    supabase
      .from('menu_imports')
      .select('id, status, created_at, created_by_name, dishes_added')
      .eq('restaurant_id', staff.restaurantId)
      .order('created_at', { ascending: false })
      .limit(5),
    aiMode(),
  ])
  if (quota.error) throw quota.error
  if (recent.error) throw recent.error
  const q = importQuotaSchema.parse(quota.data)
  if (q.activeId) redirect(`/app/menu/import/${q.activeId}`)

  const blocked = !q.enabled
    ? AI_IMPORT_DISABLED_MESSAGE
    : !mode
      ? AI_NOT_SET_UP
      : q.used >= q.limit
        ? aiImportLimitMessage(q.limit)
        : null
  const blockedText = blocked ? translateMessage(staff.lang, blocked) : null
  const usedShare = q.limit > 0 ? Math.min(100, Math.round((q.used / q.limit) * 100)) : 100

  return (
    <section className="max-w-5xl space-y-6" data-ai-mode={mode ?? 'off'}>
      <PageHeader
        eyebrow={t.menu.setupMenu}
        title={t.menu.importFromPhoto}
        description={t.import.pageDescription}
        actions={
          <Link href="/app/menu" className="btn-secondary min-h-10">
            {t.menu.backToMenu}
          </Link>
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        {blockedText ? (
          <div className="card flex items-start gap-3 p-4 sm:p-6">
            <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-mist text-muted">
              <InfoIcon className="h-5 w-5" />
            </span>
            <p className="pt-1.5 text-sm text-neutral-700">{blockedText}</p>
          </div>
        ) : (
          <UploadForm />
        )}

        <aside className="space-y-4">
          {q.enabled && (
            <div className="card space-y-3 p-4">
              <h2 className="text-sm font-semibold text-ink">{t.import.thisMonth}</h2>
              <div aria-hidden className="h-2 overflow-hidden rounded-full bg-mist">
                <div
                  className={`h-full rounded-full ${q.used >= q.limit ? 'bg-amber-500' : 'bg-brand'}`}
                  style={{ width: `${usedShare}%` }}
                />
              </div>
              <p className="text-sm text-neutral-600 tabular-nums">
                {t.import.usedOf(q.used, q.limit)}
              </p>
            </div>
          )}
          <div className="card p-4">
            <h2 className="text-sm font-semibold text-ink">{t.import.howItWorks}</h2>
            <ol className="mt-3 space-y-3">
              {steps.map((step) => (
                <li key={step.title} className="flex gap-3">
                  <span
                    aria-hidden
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-tint text-brand-strong"
                  >
                    <step.icon />
                  </span>
                  <span className="min-w-0 text-sm">
                    <span className="block font-medium text-ink">{step.title}</span>
                    <span className="block text-muted">{step.text}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </aside>
      </div>

      {recent.data.length > 0 && (
        <section aria-labelledby="recent-imports-heading" className="card overflow-hidden">
          <div className="border-b border-line px-4 py-4 sm:px-6">
            <h2 id="recent-imports-heading" className="text-base font-semibold text-ink">
              {t.import.recentImports}
            </h2>
          </div>
          <div className="md:overflow-x-auto">
            <table aria-label={t.import.recentImports} className="block w-full text-left text-sm md:table">
              <thead className="hidden md:table-header-group">
                <tr className="bg-mist text-xs font-semibold uppercase tracking-wide text-neutral-600">
                  <th className="px-4 py-3 sm:pl-6">{t.import.colStarted}</th>
                  <th className="px-4 py-3">{t.import.colBy}</th>
                  <th className="px-4 py-3">{t.import.colStatus}</th>
                  <th className="px-4 py-3">{t.import.colDishesAdded}</th>
                  <th className="px-4 py-3 sm:pr-6">
                    <span className="sr-only">{t.import.open}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="block divide-y divide-line md:table-row-group">
                {recent.data.map((row) => {
                  const startedAt = started.format(new Date(row.created_at))
                  return (
                    <tr
                      key={row.id}
                      className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-4 py-3 md:table-row md:p-0"
                    >
                      <td className="font-medium text-ink tabular-nums md:px-4 md:py-3 md:pl-6">{startedAt}</td>
                      <td className="row-start-2 text-muted md:px-4 md:py-3 md:text-ink">{row.created_by_name}</td>
                      <td className="col-start-2 row-start-1 md:px-4 md:py-3">
                        <span className={`chip ${statusTone(row.status)}`}>{t.import.chipLabels[row.status]}</span>
                      </td>
                      <td className="row-start-3 text-muted tabular-nums md:px-4 md:py-3 md:text-ink">
                        <span className="md:hidden">{t.import.dishesAddedLabel}</span>
                        {row.dishes_added ?? '—'}
                      </td>
                      <td className="col-start-2 row-span-2 row-start-2 text-right md:px-4 md:py-3 md:pr-6">
                        <Link
                          href={`/app/menu/import/${row.id}`}
                          aria-label={t.import.openImportFrom(startedAt)}
                          className="btn-secondary min-h-10"
                        >
                          {t.import.open}
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </section>
  )
}
