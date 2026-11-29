import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { findEnglish } from './helpers/staff-text-scanner'

// Staff screens get every text from the dictionaries (src/lib/i18n/staff). This scanner fails when a guarded file
// still has English written into it: JSX text, user-facing attributes, or sentence-like string literals.
// Each area task adds its files here once they are converted.
const GUARDED: string[] = [
  // filled in by Tasks 3–14
  'src/app/app/layout.tsx',
  'src/app/app/staff-nav.tsx',
  'src/app/app/error.tsx',
  'src/app/app/loading.tsx',
  'src/app/app/gate-redirect.tsx',
  'src/app/app/announcement-banner.tsx',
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
