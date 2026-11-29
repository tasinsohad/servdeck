import { formatTaka } from '@/lib/money'
import type { StaffText } from '@/lib/i18n/staff'

/** How many choices a customer makes in an option group, in the manager's words. */
export function choiceRule(t: StaffText, min: number, max: number): string {
  if (min <= 0) return t.menu.ruleOptional(max)
  return min === max ? t.menu.ruleRequired(min) : t.menu.ruleRequiredRange(min, max)
}

/** A group's options on one line, e.g. "Regular, Large +৳ 80". */
export function describeOptions(t: StaffText, options: { name_en: string; price_delta: number }[]): string {
  if (options.length === 0) return t.menu.noOptionsYet
  return options
    .map((option) => (option.price_delta > 0 ? `${option.name_en} +${formatTaka(option.price_delta)}` : option.name_en))
    .join(', ')
}
