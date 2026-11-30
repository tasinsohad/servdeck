import type { Metadata } from 'next'
import Link from 'next/link'
import { Checkbox, Field } from '@/components/field'
import { PageHeader } from '@/components/page-header'
import { requireAdmin } from '@/lib/admin/auth'
import { formatDhaka, PLAN_LABEL } from '@/lib/admin/format'
import { loadAdminPlans } from '@/lib/admin/load'
import { can } from '@/lib/admin/permissions'
import { formatTaka, takaAmount } from '@/lib/money'
import { AdminActionForm } from '../../admin-action-form'
import { updatePlanPreset, updateSubscriptionSettings } from './actions'

export const metadata: Metadata = { title: 'Plans & prices' }

const LIMIT_FIELDS = [
  ['Max tables', 'maxTables', 1, 1000],
  ['Max staff', 'maxStaff', 1, 500],
  ['Max dishes', 'maxDishes', 1, 5000],
  ['Storage (MB)', 'storageMb', 1, 100000],
  ['AI imports per month', 'aiImportsPerMonth', 0, 1000],
] as const

export default async function PlansSettingsPage() {
  const admin = await requireAdmin()
  const data = await loadAdminPlans()
  const owner = can(admin.role, 'set_plans')

  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Admin · Settings · Plans"
        title="Plans & prices"
        description="Trial length, renewal contact shown to restaurants, and the plan presets applied when assigning a plan."
        actions={
          <Link href="/admin/settings" className="btn-secondary">
            Platform settings
          </Link>
        }
      />

      <section aria-label="Trial and renewal contact" className="card shadow-sm">
        <div className="border-b border-line px-4 py-4 sm:px-6">
          <h2 className="text-base font-semibold text-ink">Trial length & renewal contact</h2>
          <p className="mt-0.5 text-sm text-muted">
            New restaurants start with the Trial plan limits for this many days. Contact details appear on restaurant subscription screens.
          </p>
        </div>
        <div className="p-4 sm:p-6">
          {owner ? (
            <AdminActionForm label="Save trial and contacts" tone="primary" action={updateSubscriptionSettings}>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Trial length (days)" name="trialDays" type="number" min={1} max={90} defaultValue={data.trialDays} required />
                <Field label="Renewal phone" name="renewPhone" defaultValue={data.renewPhone} maxLength={40} placeholder="+880 17..." />
                <Field label="Renewal WhatsApp" name="renewWhatsapp" defaultValue={data.renewWhatsapp} maxLength={40} placeholder="+880 17..." />
                <Field label="bKash number" name="renewBkash" defaultValue={data.renewBkash} maxLength={40} placeholder="017..." />
              </div>
            </AdminActionForm>
          ) : (
            <dl className="grid gap-3 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-neutral-600">Trial length</dt>
                <dd className="font-medium tabular-nums">{data.trialDays} days</dd>
              </div>
              <div>
                <dt className="text-neutral-600">Phone</dt>
                <dd className="font-medium">{data.renewPhone || '—'}</dd>
              </div>
              <div>
                <dt className="text-neutral-600">WhatsApp</dt>
                <dd className="font-medium">{data.renewWhatsapp || '—'}</dd>
              </div>
              <div>
                <dt className="text-neutral-600">bKash</dt>
                <dd className="font-medium">{data.renewBkash || '—'}</dd>
              </div>
            </dl>
          )}
        </div>
      </section>

      <div className="space-y-4">
        {data.presets.map((preset) => {
          const title = PLAN_LABEL[preset.plan]
          return (
            <section key={preset.plan} aria-label={`${title} preset`} className="card shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-4 sm:px-6">
                <div>
                  <h2 className="text-base font-semibold text-ink">{title}</h2>
                  <p className="mt-0.5 text-xs text-neutral-600">
                    {preset.plan === 'trial'
                      ? 'Applied automatically to every new restaurant at sign-up.'
                      : 'Existing restaurants keep their current limits until a plan is next assigned.'}
                  </p>
                </div>
                <span className="chip bg-mist text-neutral-700">
                  {preset.monthlyPrice !== null ? `${formatTaka(preset.monthlyPrice)} / month` : 'No preset price'}
                </span>
              </div>
              <div className="space-y-3 p-4 sm:p-6">
                {owner ? (
                  <AdminActionForm label={`Save ${title} preset`} tone="secondary" action={updatePlanPreset.bind(null, preset.plan)}>
                    <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
                      {preset.plan !== 'trial' && (
                        <Field
                          label="Monthly price (৳)"
                          name="monthlyPrice"
                          defaultValue={preset.monthlyPrice !== null ? takaAmount(preset.monthlyPrice) : ''}
                          required={preset.plan !== 'custom'}
                          placeholder={preset.plan === 'custom' ? 'Optional' : undefined}
                        />
                      )}
                      {LIMIT_FIELDS.map(([label, name, min, max]) => (
                        <Field
                          key={name}
                          label={label}
                          name={name}
                          type="number"
                          min={min}
                          max={max}
                          defaultValue={preset[name]}
                          required
                        />
                      ))}
                    </div>
                    <Checkbox
                      label='Allow removing "Powered by Servdeck" on QR cards'
                      name="qrBrandingRemovable"
                      defaultChecked={preset.qrBrandingRemovable}
                    />
                  </AdminActionForm>
                ) : (
                  <dl className="grid gap-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
                    <div>
                      <dt className="text-neutral-600">Tables</dt>
                      <dd className="font-medium tabular-nums">{preset.maxTables}</dd>
                    </div>
                    <div>
                      <dt className="text-neutral-600">Staff</dt>
                      <dd className="font-medium tabular-nums">{preset.maxStaff}</dd>
                    </div>
                    <div>
                      <dt className="text-neutral-600">Dishes</dt>
                      <dd className="font-medium tabular-nums">{preset.maxDishes}</dd>
                    </div>
                    <div>
                      <dt className="text-neutral-600">Storage</dt>
                      <dd className="font-medium tabular-nums">{preset.storageMb} MB</dd>
                    </div>
                    <div>
                      <dt className="text-neutral-600">AI imports / mo</dt>
                      <dd className="font-medium tabular-nums">{preset.aiImportsPerMonth}</dd>
                    </div>
                    <div>
                      <dt className="text-neutral-600">QR branding</dt>
                      <dd className="font-medium">{preset.qrBrandingRemovable ? 'Removable' : 'Servdeck branded'}</dd>
                    </div>
                  </dl>
                )}
                <p className="text-xs text-neutral-600">Updated {formatDhaka(preset.updatedAt)}.</p>
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
