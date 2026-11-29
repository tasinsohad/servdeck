/** ৳ 100,000 — the most a dish or an option can cost. */
export const MAX_PRICE_POISHA = 10_000_000

const BANGLA_DIGITS = '০১২৩৪৫৬৭৮৯'

/** Bangla digits (০–৯) → English digits; everything else is left alone. */
export function toLatinDigits(input: string): string {
  return input.replace(/[০-৯]/g, (digit) => String(BANGLA_DIGITS.indexOf(digit)))
}

/**
 * A taka amount typed by a manager → integer poisha, or null.
 * Accepts "250", "250.5", "৳ 1,250", "Tk 99" and Bangla digits; at most 2 decimals; 0 to `max` (৳ 100,000 by default).
 */
export function parseTaka(input: string, max: number = MAX_PRICE_POISHA): number | null {
  const cleaned = toLatinDigits(input)
    .replace(/[৳,\s]/g, '')
    .replace(/^tk\.?/i, '')
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(cleaned)
  if (!match) return null
  const poisha = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  return poisha <= max ? poisha : null
}

/** Poisha → "250", "250.50" or "-0.50" (Latin digits; the value a price field shows). Throws on non-integers. */
export function takaAmount(poisha: number): string {
  if (!Number.isInteger(poisha)) throw new RangeError(`poisha must be an integer, got ${poisha}`)
  const sign = poisha < 0 ? '-' : ''
  const abs = Math.abs(poisha)
  const whole = Math.floor(abs / 100)
  const rest = abs % 100
  return rest === 0 ? `${sign}${whole}` : `${sign}${whole}.${String(rest).padStart(2, '0')}`
}

/** Poisha → "৳ 250" or "৳ 250.50", in both languages. */
export function formatTaka(poisha: number): string {
  return `৳ ${takaAmount(poisha)}`
}
