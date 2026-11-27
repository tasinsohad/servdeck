import { formatTaka } from '@/lib/money'

/** How many choices a customer makes in an option group, in the manager's words. */
export function choiceRule(min: number, max: number): string {
  if (min <= 0) return `Optional · up to ${max}`
  return min === max ? `Required · choose ${min}` : `Required · choose ${min}–${max}`
}

/** A group's options on one line, e.g. "Regular, Large +৳ 80". */
export function describeOptions(options: { name_en: string; price_delta: number }[]): string {
  if (options.length === 0) return 'No options yet'
  return options
    .map((option) => (option.price_delta > 0 ? `${option.name_en} +${formatTaka(option.price_delta)}` : option.name_en))
    .join(', ')
}
