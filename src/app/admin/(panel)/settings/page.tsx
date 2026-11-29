import type { Metadata } from 'next'
import { Checkbox, Field, TextArea } from '@/components/field'
import { aiProviderLabel, aiProviderOptions, aiSettingsForRole } from '@/lib/admin/ai-settings'
import { requireAdmin } from '@/lib/admin/auth'
import { formatDhaka } from '@/lib/admin/format'
import { loadAdmins, loadPlatformSettings } from '@/lib/admin/load'
import { ADMIN_ROLE_LABEL, can } from '@/lib/admin/permissions'
import { PageHeader } from '@/components/page-header'
import { AdminActionForm } from '../admin-action-form'
import { sweepOrphanFiles, updatePlatformSettings } from './actions'
import { AiSettingsControls } from './ai-settings-section'

export const metadata: Metadata = { title: 'Settings' }

const LIMIT_FIELDS = [
  ['Max tables', 'maxTables', 1, 1000],
  ['Max staff', 'maxStaff', 1, 500],
  ['Max dishes', 'maxDishes', 1, 5000],
  ['Storage (MB)', 'storageMb', 1, 100000],
  ['AI imports per month', 'aiImportsPerMonth', 0, 1000],
] as const

export default async function SettingsPage() {
  const admin = await requireAdmin()
  const [settings, admins] = await Promise.all([loadPlatformSettings(), loadAdmins()])
  const owner = can(admin.role, 'update_settings')
  const ai = aiSettingsForRole(settings.ai, admin.role)

  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Admin · Settings"
        title="Settings"
        description="Platform-wide switches. Changes apply at once and are logged."
      />

      <section aria-label="Platform settings" className="card shadow-sm">
        <div className="border-b border-line px-4 py-4 sm:px-6">
          <h2 className="text-base font-semibold text-ink">Platform settings</h2>
          <p className="mt-0.5 text-sm text-muted">Sign-ups, the staff announcement banner and the defaults for new restaurants.</p>
        </div>
        <div className="space-y-4 p-4 sm:p-6">
        {owner ? (
          <AdminActionForm
            label="Save settings"
            tone="primary"
            action={updatePlatformSettings}
            confirmChange={[{ name: 'signupsOpen', to: false, message: 'Close sign-ups? No new restaurants can register until you reopen them.' }]}
          >
            <Checkbox label="New restaurant sign-ups open" name="signupsOpen" defaultChecked={settings.signupsOpen} />
            <Checkbox label="Show announcement banner to restaurant staff" name="bannerEnabled" defaultChecked={settings.bannerEnabled} />
            <TextArea label="Banner text (English)" name="bannerTextEn" rows={2} maxLength={280} defaultValue={settings.bannerTextEn} />
            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold text-ink">Default limits for new restaurants (Free plan)</legend>
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {LIMIT_FIELDS.map(([label, name, min, max]) => (
                  <Field
                    key={name}
                    label={label}
                    name={name}
                    type="number"
                    min={min}
                    max={max}
                    defaultValue={settings.defaults[name]}
                    required
                  />
                ))}
              </div>
            </fieldset>
          </AdminActionForm>
        ) : (
          <>
            <p className="text-sm text-muted">Only owner admins can change platform settings.</p>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-neutral-600">Sign-ups</dt>
                <dd className="font-medium">{settings.signupsOpen ? 'Open' : 'Closed'}</dd>
              </div>
              <div>
                <dt className="text-neutral-600">Banner</dt>
                <dd className="font-medium">{settings.bannerEnabled ? settings.bannerTextEn : 'Off'}</dd>
              </div>
            </dl>
          </>
        )}
        <p className="text-xs text-neutral-600">Last changed {formatDhaka(settings.updatedAt)}.</p>
        </div>
      </section>

      <section aria-label="AI menu import" className="card shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-4 sm:px-6">
          <div>
            <h2 className="text-base font-semibold text-ink">AI menu import</h2>
            <p className="mt-0.5 text-sm text-muted">
              Managers can turn photos of a printed menu into dishes. Choose the AI provider and save its API key here.
            </p>
          </div>
          <span
            data-testid="ai-import-switch"
            className={`chip ${ai.enabled ? 'bg-brand-tint text-brand-strong' : 'bg-mist text-neutral-700'}`}
          >
            {ai.enabled ? 'On' : 'Off'}
          </span>
        </div>
        <div className="space-y-4 p-4 sm:p-6">
          {owner ? (
            <AiSettingsControls ai={ai} providers={aiProviderOptions()} />
          ) : (
            <>
              <p className="text-sm text-muted">Only owner admins can change AI settings.</p>
              <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <dt className="text-neutral-600">AI menu import</dt>
                  <dd className="font-medium">{ai.enabled ? 'On' : 'Off'}</dd>
                </div>
                <div>
                  <dt className="text-neutral-600">Provider</dt>
                  <dd className="font-medium">{aiProviderLabel(ai.provider)}</dd>
                </div>
                <div>
                  <dt className="text-neutral-600">Model</dt>
                  <dd className="font-medium break-all">{ai.model ?? 'Default'}</dd>
                </div>
                <div>
                  <dt className="text-neutral-600">API key</dt>
                  <dd className="font-medium">
                    {ai.keySaved ? (ai.keyMismatch ? 'Saved for another provider (not used)' : 'Saved') : 'Not saved'}
                  </dd>
                </div>
              </dl>
            </>
          )}
          <p className="text-xs text-neutral-600">Last changed {formatDhaka(ai.updatedAt)}.</p>
        </div>
      </section>

      <section aria-label="Admins" className="card overflow-hidden shadow-sm">
        <div className="space-y-1 border-b border-line px-4 py-4 sm:px-6">
          <h2 className="text-base font-semibold text-ink">Admins</h2>
          <p className="text-sm text-muted">
            Add or remove admins from the command line: <code className="rounded bg-mist px-1">npm run admin:add -- &lt;email&gt; &lt;owner|support&gt;</code>
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-mist text-left text-xs font-semibold uppercase tracking-wide text-neutral-600">
              <tr>
                <th scope="col" className="px-4 py-3">Email</th>
                <th scope="col" className="px-4 py-3">Role</th>
                <th scope="col" className="px-4 py-3">Authenticator</th>
                <th scope="col" className="px-4 py-3">Last login</th>
                <th scope="col" className="px-4 py-3">Added</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {admins.map((entry) => (
                <tr key={entry.userId} className="transition-colors hover:bg-mist/60">
                  <td className="px-4 py-3">{entry.email ?? '—'}</td>
                  <td className="px-4 py-3">{ADMIN_ROLE_LABEL[entry.role]}</td>
                  <td className="px-4 py-3">
                    <span className={`chip ${entry.totpVerified ? 'bg-brand-tint text-brand-strong' : 'bg-amber-50 text-amber-800'}`}>
                      {entry.totpVerified ? 'Set up' : 'Not set up'}
                    </span>
                  </td>
                  <td className="px-4 py-3 tabular-nums">{formatDhaka(entry.lastLoginAt)}</td>
                  <td className="px-4 py-3 tabular-nums">{formatDhaka(entry.createdAt, false)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-label="Storage" className="card border-red-200 shadow-sm">
        <div className="border-b border-red-200 px-4 py-4 sm:px-6">
          <h2 className="text-base font-semibold text-ink">Storage</h2>
          <p className="mt-0.5 text-sm text-muted">
            Uploads go only into a restaurant&apos;s items/ and logo/ folders, up to its storage limit. Files no dish or logo
            has used for a day (replaced photos, deleted restaurants, abandoned uploads) can be removed here.
          </p>
        </div>
        <div className="p-4 sm:p-6">
        {owner ? (
          <AdminActionForm
            label="Remove orphan files"
            tone="danger"
            action={sweepOrphanFiles}
            confirm="Remove every menu image that no dish or logo uses? This cannot be undone."
          />
        ) : (
          <p className="text-sm text-muted">Only owner admins can remove files.</p>
        )}
        </div>
      </section>
    </div>
  )
}
