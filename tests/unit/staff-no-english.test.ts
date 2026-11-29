import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { findEnglish } from './helpers/staff-text-scanner'

// Staff screens get every text from the dictionaries (src/lib/i18n/staff). This scanner fails when a guarded file
// still has English written into it: JSX text, user-facing attributes, or sentence-like string literals.
// Each area task adds its files here once they are converted.
// Completeness: every .tsx under src/app/app, login, signup, auth and suspended is listed below, except
// src/components/auth-language-switch.tsx (outside those folders; it shows the language names on purpose).
// src/lib/push/desktop-alerts.ts has no display text and is not guarded.
const GUARDED: string[] = [
  // filled in by Tasks 3–14
  'src/app/app/layout.tsx',
  'src/app/app/staff-nav.tsx',
  'src/app/app/error.tsx',
  'src/app/app/loading.tsx',
  'src/app/app/gate-redirect.tsx',
  'src/app/app/announcement-banner.tsx',
  'src/app/app/language-menu.tsx',
  'src/app/app/settings/settings-form.tsx',
  'src/app/app/kitchen/page.tsx',
  'src/app/app/kitchen/kitchen-board.tsx',
  'src/app/app/kitchen/sold-out-list.tsx',
  'src/app/app/kitchen/loading.tsx',
  'src/app/app/orders/order-action-button.tsx',
  'src/app/app/orders/order-lines.tsx',
  'src/app/app/orders/reject-order-form.tsx',
  'src/app/app/live/page.tsx',
  'src/app/app/live/help-calls-panel.tsx',
  'src/app/app/live/push-setup.tsx',
  'src/app/app/live/ready-list.tsx',
  'src/app/app/live/tab-card.tsx',
  'src/app/app/live/loading.tsx',
  'src/app/app/live-updates.tsx',
  'src/app/app/on-shift-toggle.tsx',
  'src/app/app/chime-button.tsx',
  'src/app/app/desktop-alert-button.tsx',
  'src/app/app/page.tsx',
  'src/app/app/overview/page.tsx',
  'src/app/app/overview/overview-dashboard.tsx',
  'src/app/app/overview/overview-alerts.tsx',
  'src/app/app/overview/call-age.tsx',
  'src/app/login/page.tsx',
  'src/app/login/login-form.tsx',
  'src/app/signup/page.tsx',
  'src/app/signup/signup-form.tsx',
  'src/app/auth/recovery/page.tsx',
  'src/app/auth/recovery/recovery-form.tsx',
  'src/app/suspended/page.tsx',
  'src/app/app/menu/page.tsx',
  'src/app/app/menu/loading.tsx',
  'src/app/app/menu/add-category-form.tsx',
  'src/app/app/menu/add-dish-form.tsx',
  'src/app/app/menu/category-section.tsx',
  'src/app/app/menu/dish-options-builder.tsx',
  'src/app/app/menu/items/[id]/page.tsx',
  'src/app/app/menu/items/[id]/loading.tsx',
  'src/app/app/menu/items/[id]/dish-form.tsx',
  'src/app/app/menu/items/[id]/option-groups.tsx',
  'src/app/app/menu/items/[id]/photo-form.tsx',
  'src/components/photo-picker.tsx',
  'src/components/form-dialog.tsx',
  'src/components/confirm-submit.tsx',
  'src/components/overflow-menu.tsx',
  'src/components/page-header.tsx',
  'src/app/app/menu/import/page.tsx',
  'src/app/app/menu/import/loading.tsx',
  'src/app/app/menu/import/upload-form.tsx',
  'src/app/app/menu/import/[id]/page.tsx',
  'src/app/app/menu/import/[id]/loading.tsx',
  'src/app/app/menu/import/[id]/import-progress.tsx',
  'src/app/app/menu/import/[id]/review-editor.tsx',
  'src/app/app/menu/import/[id]/discard-import.tsx',
  'src/app/app/tables/page.tsx',
  'src/app/app/tables/loading.tsx',
  'src/app/app/tables/add-tables-form.tsx',
  'src/app/app/tables/table-row.tsx',
  'src/app/app/tables/print/page.tsx',
  'src/app/app/tables/print/print-button.tsx',
  'src/app/app/staff/page.tsx',
  'src/app/app/staff/create-staff-form.tsx',
  'src/app/app/staff/staff-row.tsx',
  'src/app/app/settings/page.tsx',
  'src/app/app/settings/loading.tsx',
  'src/app/app/staff/loading.tsx',
  'src/app/app/settings/logo-form.tsx',
  'src/app/app/change-password-form.tsx',
]

function findings(file: string): string[] {
  return findEnglish(readFileSync(join(process.cwd(), file), 'utf8'))
}

describe('staff screens have no hard-coded English', () => {
  it('has guarded files once areas are converted', () => {
    expect(Array.isArray(GUARDED)).toBe(true)
  })
  it.each(GUARDED.map((file) => [file]))('%s', (file) => {
    expect(findings(file)).toEqual([])
  })
})
