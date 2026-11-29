/** Words that may appear as they are (brand and technical names). */
const ALLOWED = [/^Servdeck$/, /^bKash$/, /^Nagad$/, /^QR$/, /^৳$/]

// Keyboard event key names compared in handlers (event.key === 'Escape'): not display text.
const KEY_NAMES = new Set(['Escape', 'Enter', 'Tab', 'Backspace', 'Delete', 'Home', 'End', 'Shift', 'Control', 'Alt', 'Meta'])

// Text between a tag end (or a closing brace) and the next tag (or an opening brace).
const JSX_TEXT = /([>}])([^<>{}]*[A-Za-z]{2,}[^<>{}]*)([<{])/g
// Whitespace, digits, punctuation and HTML entities only: nothing a person reads as a word.
const NON_WORD_TEXT = /^(?:[\s\d#.,:;·×+\-–—/%()]|&[a-z#0-9]+;)*$/
const ATTRIBUTES =
  /\b(?:aria-label|placeholder|title|alt|label|description|hint|message|confirm|subtitle|eyebrow|text|action)=(?:"([^"]*[A-Za-z]{2,}[^"]*)"|\{'([^']*[A-Za-z]{2,}[^']*)'\})/g
// 'Mark ready', "Choose a photo", `Table ${x} wants water`: capital letter, a word, a space or comma, more.
const SENTENCES = /(?:'([A-Z][a-z]+[ ,][^'\n]*[a-z][^'\n]*)'|"([A-Z][a-z]+[ ,][^"\n]*[a-z][^"\n]*)"|`([A-Z][a-z]+[ ,][^`\n]*[a-z][^`\n]*)`)/g
// 'Available': one capitalised word on its own in quotes.
const SINGLE_WORD = /(['"`])([A-Z][a-z]{2,})\1/g

// Code that happens to sit between > and <: arrow functions, ternaries, calls, assignments, keywords.
function looksLikeCode(text: string): boolean {
  return (
    /=>|[=;]/.test(text) ||
    /\s\?\s/.test(text) ||
    /\w\(/.test(text) ||
    /^\s*[()]/.test(text) ||
    /^\s*(?:else|catch|finally|while|return|const|let|var|function|if|for|export)\b/.test(text) ||
    /^\s*:\s*\w+\)/.test(text) ||
    text.includes('`') ||
    /\n\s*(?:return|const|let|var|if|export|function)\b/.test(text) ||
    (text.match(/\(/g) ?? []).length !== (text.match(/\)/g) ?? []).length
  )
}

// True when the `}` at `index` closes a JSX expression container ({t.x} between tags), not a code block or object.
function closesJsxContainer(code: string, index: number): boolean {
  let depth = 0
  for (let i = index; i >= 0; i--) {
    if (code[i] === '}') depth++
    else if (code[i] === '{' && --depth === 0) {
      const before = code.slice(0, i).trimEnd()
      const last = before[before.length - 1]
      if (last === '>') return before[before.length - 2] !== '='
      if (last === '}') return closesJsxContainer(code, before.length - 1)
      return /[A-Za-z]$/.test(before) && !/\b(?:else|try|finally|return|do)$/.test(before) && !/\)\s*$/.test(before)
    }
  }
  return false
}

/** Returns every piece of hard-coded English found in a staff screen's source (empty when it is clean). */
export function findEnglish(source: string): string[] {
  const code = source
    // import/export lines (also multi-line imports), comments and className strings are not texts people read
    .replace(/^\s*import[\s\S]*?from\s*['"][^'"]*['"]/gm, '')
    .replace(/^\s*(import|export \{|export type).*$/gm, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/className=(?:"[^"]*"|\{`[^`]*`\}|\{'[^']*'\})/g, '')
  const found: string[] = []
  for (const match of code.matchAll(JSX_TEXT)) {
    const text = match[2].trim()
    const before = code[(match.index ?? 0) - 1]
    if (match[1] === '>' && (before === '=' || before === '-')) continue // => and ->
    if (match[1] === '}' && !closesJsxContainer(code, match.index ?? 0)) continue
    if (!text || NON_WORD_TEXT.test(text) || looksLikeCode(match[2])) continue
    found.push(text)
  }
  for (const match of code.matchAll(ATTRIBUTES)) found.push((match[1] ?? match[2]).trim())
  for (const match of code.matchAll(SENTENCES)) found.push((match[1] ?? match[2] ?? match[3]).trim())
  for (const match of code.matchAll(SINGLE_WORD)) if (!KEY_NAMES.has(match[2])) found.push(match[2])
  return found.filter((text) => !ALLOWED.some((re) => re.test(text)))
}
