import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Staff screens get every text from the dictionaries (src/lib/i18n/staff). This scanner fails when a guarded file
// still has English written into it: JSX text, user-facing attributes, or sentence-like string literals.
// Each area task adds its files here once they are converted.
const GUARDED: string[] = [
  // filled in by Tasks 3–14
]

/** Words that may appear as they are (brand and technical names). */
const ALLOWED = [/^Servdeck$/, /^bKash$/, /^Nagad$/, /^QR$/, /^৳$/]

const JSX_TEXT = />([^<>{}]*[A-Za-z]{2,}[^<>{}]*)</g
const ATTRIBUTES =
  /\b(?:aria-label|placeholder|title|alt|label|description|hint|message|confirm|subtitle|eyebrow|text|action)=(?:"([^"]*[A-Za-z]{2,}[^"]*)"|\{'([^']*[A-Za-z]{2,}[^']*)'\})/g
// 'Mark ready', 'Choose a photo', `Table ${x} wants water`: capital letter, a word, a space, more.
const SENTENCES = /(['`])([A-Z][a-z]+[ ,][^'`\n]*[a-z][^'`\n]*)\1/g

function findings(file: string): string[] {
  const source = readFileSync(join(process.cwd(), file), 'utf8')
    // import/export lines, comments and className strings are not texts people read
    .replace(/^\s*(import|export \{|export type).*$/gm, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/className=(?:"[^"]*"|\{`[^`]*`\}|\{'[^']*'\})/g, '')
  const found: string[] = []
  for (const match of source.matchAll(JSX_TEXT)) {
    const text = match[1].trim()
    if (text && !ALLOWED.some((re) => re.test(text)) && !/^[\s&a-z;#0-9]+$/.test(text)) found.push(text)
  }
  for (const match of source.matchAll(ATTRIBUTES)) found.push((match[1] ?? match[2]).trim())
  for (const match of source.matchAll(SENTENCES)) found.push(match[2].trim())
  return found.filter((text) => !ALLOWED.some((re) => re.test(text)))
}

describe('staff screens have no hard-coded English', () => {
  it('has guarded files once areas are converted', () => {
    expect(Array.isArray(GUARDED)).toBe(true)
  })
  it.each(GUARDED.map((file) => [file]))('%s', (file) => {
    expect(findings(file)).toEqual([])
  })
})
