import { categorySchema, dishSchema, optionGroupSchema, optionSchema } from '@/lib/menu/schemas'
import {
  NEW_CATEGORY,
  type DraftCategory,
  type DraftDish,
  type DraftGroup,
  type DraftOption,
  type PriceFlag,
  type ReviewDraft,
} from './draft'

// The reviewed draft → apply_menu_import()'s payload, with the manual menu forms' zod schemas (names, lengths,
// taka → poisha, choice limits) so an import can never store what the forms would refuse. Anything wrong becomes
// an issue on its line; the database checks it all again (20261201000210_menu_import_apply.sql).

export type ApplyOption = { nameEn: string; nameBn: string; priceDelta: number }
export type ApplyGroup = { nameEn: string; nameBn: string; minSelect: number; maxSelect: number; options: ApplyOption[] }
export type ApplyDish = {
  nameEn: string
  nameBn: string
  descriptionEn: string
  descriptionBn: string
  price: number
  groups: ApplyGroup[]
}
export type ApplyCategory = { existingId: string | null; nameEn: string; nameBn: string; dishes: ApplyDish[] }
export type ApplyPayload = { categories: ApplyCategory[] }
/** key: the category, dish, group or option the problem belongs to ('draft' for the whole document). */
export type DraftIssue = { key: string; message: string }
/** dishKeys: the draft key of each dish, in the payload's order (apply_menu_import returns their ids the same way). */
export type ApplyResult =
  | { ok: true; payload: ApplyPayload; dishes: number; dishKeys: string[] }
  | { ok: false; issues: DraftIssue[] }

export const NOTHING_TO_ADD = 'Nothing to add: every dish was removed.'
/** apply_menu_import adds at most this many dishes in one go (20261201000210_menu_import_apply.sql). */
export const MAX_IMPORT_DISHES = 500

export function tooManyDishesMessage(dishes: number): string {
  return `One import can add up to ${MAX_IMPORT_DISHES} dishes. Remove ${dishes - MAX_IMPORT_DISHES} or import the menu in parts.`
}

const dishFields = dishSchema.omit({ categoryId: true })

type ParseError = { issues: { message: string; path: PropertyKey[] }[] }

/** Each message of a failed parse once, leaving out one field (a flagged price already has its own message). */
function messages(error: ParseError, skipField?: string): string[] {
  return [...new Set(error.issues.filter((issue) => issue.path[0] !== skipField).map((issue) => issue.message))]
}

function label(item: { nameEn: string; nameBn: string }, fallback: string): string {
  return item.nameEn.trim() || item.nameBn.trim() || fallback
}

function priceIssue(flag: PriceFlag | null, name: string): string[] {
  if (flag === 'unreadable') return [`Enter the price of ${name}`]
  if (flag === 'unsure') return [`Check the price of ${name}`]
  return []
}

function report(issues: DraftIssue[], key: string, found: string[]) {
  for (const message of found) issues.push({ key, message })
}

function buildOption(option: DraftOption, issues: DraftIssue[]): ApplyOption | null {
  const flagged = priceIssue(option.flag, label(option, 'this option'))
  const parsed = optionSchema.safeParse({ nameEn: option.nameEn, nameBn: option.nameBn, priceDelta: option.priceDelta })
  const found = [...flagged, ...(parsed.success ? [] : messages(parsed.error, flagged.length > 0 ? 'priceDelta' : undefined))]
  report(issues, option.key, found)
  return parsed.success && found.length === 0 ? parsed.data : null
}

function buildGroup(group: DraftGroup, issues: DraftIssue[]): ApplyGroup | null {
  const parsed = optionGroupSchema.safeParse({
    nameEn: group.nameEn,
    nameBn: group.nameBn,
    minSelect: group.minSelect,
    maxSelect: group.maxSelect,
  })
  const found = parsed.success ? [] : messages(parsed.error)
  if (parsed.success && parsed.data.minSelect > group.options.length) {
    found.push(`${label(group, 'This group')} needs at least ${parsed.data.minSelect} options, or a lower minimum`)
  }
  report(issues, group.key, found)
  const options = group.options.map((option) => buildOption(option, issues))
  const valid = options.filter((option): option is ApplyOption => option !== null)
  if (!parsed.success || found.length > 0 || valid.length !== options.length) return null
  return { ...parsed.data, options: valid }
}

function buildDish(dish: DraftDish, issues: DraftIssue[]): ApplyDish | null {
  const flagged = priceIssue(dish.flag, label(dish, 'this dish'))
  const parsed = dishFields.safeParse({
    nameEn: dish.nameEn,
    nameBn: dish.nameBn,
    descriptionEn: dish.descriptionEn,
    descriptionBn: dish.descriptionBn,
    price: dish.price,
  })
  const found = [...flagged, ...(parsed.success ? [] : messages(parsed.error, flagged.length > 0 ? 'price' : undefined))]
  report(issues, dish.key, found)
  const groups = dish.groups.map((group) => buildGroup(group, issues))
  const valid = groups.filter((group): group is ApplyGroup => group !== null)
  if (!parsed.success || found.length > 0 || valid.length !== groups.length) return null
  return { ...parsed.data, groups: valid }
}

function buildCategory(category: DraftCategory, known: Set<string>, issues: DraftIssue[]): ApplyCategory | null {
  let head: Omit<ApplyCategory, 'dishes'> | null = null
  if (category.target === NEW_CATEGORY) {
    const parsed = categorySchema.safeParse({ nameEn: category.nameEn, nameBn: category.nameBn })
    if (parsed.success) head = { existingId: null, ...parsed.data }
    else report(issues, category.key, messages(parsed.error))
  } else if (known.has(category.target)) {
    head = { existingId: category.target, nameEn: '', nameBn: '' }
  } else {
    report(issues, category.key, [`Pick where to add ${label(category, 'this category')}`])
  }
  const dishes = category.dishes.map((dish) => buildDish(dish, issues))
  const valid = dishes.filter((dish): dish is ApplyDish => dish !== null)
  return head && valid.length === dishes.length ? { ...head, dishes: valid } : null
}

/** categoryIds: the restaurant's existing categories (a merge target must be one of them). */
export function toApplyPayload(draft: ReviewDraft, categoryIds: readonly string[]): ApplyResult {
  const issues: DraftIssue[] = []
  const known = new Set(categoryIds)
  const withDishes = draft.categories.filter((category) => category.dishes.length > 0)
  const categories = withDishes.map((category) => buildCategory(category, known, issues))
  const dishes = withDishes.reduce((sum, category) => sum + category.dishes.length, 0)
  if (dishes === 0) issues.push({ key: 'draft', message: NOTHING_TO_ADD })
  if (dishes > MAX_IMPORT_DISHES) issues.push({ key: 'draft', message: tooManyDishesMessage(dishes) })
  const valid = categories.filter((category): category is ApplyCategory => category !== null)
  if (issues.length > 0 || valid.length !== categories.length) return { ok: false, issues }
  const dishKeys = withDishes.flatMap((category) => category.dishes.map((dish) => dish.key))
  return { ok: true, payload: { categories: valid }, dishes, dishKeys }
}
