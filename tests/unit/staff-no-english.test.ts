import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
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
  'src/app/app/subscription-banner.tsx',
  'src/app/app/language-menu.tsx',
  'src/app/app/settings/settings-form.tsx',
  'src/app/app/settings/shift-settings-form.tsx',
  'src/app/app/settings/bill-settings-form.tsx',
  'src/app/app/settings/payment-methods.tsx',
  'src/app/app/settings/subscription/page.tsx',
  'src/app/app/kitchen/page.tsx',
  'src/app/app/kitchen/kitchen-board.tsx',
  'src/app/app/kitchen/sold-out-list.tsx',
  'src/app/app/kitchen/loading.tsx',
  'src/app/app/kitchen/use-ticket-printer.tsx',
  'src/app/app/kitchen/print-ticket-button.tsx',
  'src/app/app/kitchen/ticket-station.tsx',
  'src/app/app/orders/order-action-button.tsx',
  'src/app/app/orders/order-lines.tsx',
  'src/app/app/orders/reject-order-form.tsx',
  'src/app/app/live/page.tsx',
  'src/app/app/live/help-calls-panel.tsx',
  'src/app/app/live/push-setup.tsx',
  'src/app/app/live/ready-list.tsx',
  'src/app/app/live/tab-card.tsx',
  'src/app/app/live/bill-panel.tsx',
  'src/app/app/live/take-order.tsx',
  'src/app/app/live/staff-dish-form.tsx',
  'src/app/app/live/free-tables.tsx',
  'src/app/app/live/takeaway-section.tsx',
  'src/app/app/live/parcel-card.tsx',
  'src/app/app/bills/bluetooth-print.tsx',
  'src/app/app/bills/print-bill-button.tsx',
  'src/app/app/bills/use-in-page-print.tsx',
  'src/app/app/bills/receipt-paper.tsx',
  'src/app/app/printer/page.tsx',
  'src/app/app/printer/printer-setup.tsx',
  'src/app/app/printer/loading.tsx',
  'src/app/app/live/loading.tsx',
  'src/app/app/live-updates.tsx',
  'src/app/app/on-shift-toggle.tsx',
  'src/app/app/chime-button.tsx',
  'src/app/app/waiter-call-ringer.tsx',
  'src/app/app/native-app-setup.tsx',
  'src/app/app/desktop-alert-button.tsx',
  'src/app/app/profile-menu.tsx',
  'src/app/app/account/page.tsx',
  'src/app/app/shift-settings-card.tsx',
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
  'src/app/app/tables/card-download.tsx',
  'src/app/app/tables/takeaway-qr-card.tsx',
  'src/app/app/tables/regenerate-takeaway-qr.tsx',
  'src/app/app/tables/print/page.tsx',
  'src/app/app/tables/print/print-button.tsx',
  'src/app/app/tables/qr/page.tsx',
  'src/app/app/tables/qr/loading.tsx',
  'src/app/app/tables/qr/qr-designer.tsx',
  'src/app/app/staff/page.tsx',
  'src/app/app/staff/create-staff-form.tsx',
  'src/app/app/staff/staff-row.tsx',
  'src/app/app/settings/page.tsx',
  'src/app/app/settings/loading.tsx',
  'src/app/app/staff/loading.tsx',
  'src/app/app/settings/logo-form.tsx',
  'src/app/app/change-password-form.tsx',
  'src/components/staff-loading-shell.tsx',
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

// Files inside the staff folders that are deliberately not guarded, with the reason.
const EXCEPTIONS: Record<string, string> = {}

function tsxFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`
    if (entry.isDirectory()) out.push(...tsxFiles(path))
    else if (entry.name.endsWith('.tsx')) out.push(path)
  }
  return out
}

describe('the guarded list is complete', () => {
  const folders = ['src/app/app', 'src/app/login', 'src/app/signup', 'src/app/auth', 'src/app/suspended']
  const all = folders.flatMap(tsxFiles)
  it('finds the staff files', () => {
    expect(all.length).toBeGreaterThan(40)
  })
  it.each(all.map((file) => [file]))('%s is guarded or an explicit exception', (file) => {
    expect(GUARDED.includes(file) || file in EXCEPTIONS).toBe(true)
  })
  it('lists no file that does not exist', () => {
    for (const file of GUARDED) expect(() => readFileSync(join(process.cwd(), file))).not.toThrow()
  })
})
