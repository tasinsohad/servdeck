import { z } from 'zod'
import type {
  ExtractedDish,
  ExtractedGroup,
  ExtractedMenu,
  ExtractedOption,
  ExtractedPrice,
  TextSource,
} from '@/lib/ai/menu-schema'
import { MAX_GROUPS, MAX_OPTIONS } from '@/lib/menu/schemas'
import { parseTaka, takaAmount } from '@/lib/money'

// The review document: what the reader found, in the shape the review screen edits. Prices and choice counts stay
// text (as a manager types them) until the apply step parses them with the menu forms' rules (apply.ts).
// Stored as menu_imports.result and sent back by the review screen, so its shape is checked both times.

export const TEXT_FIELDS = ['nameEn', 'nameBn', 'descriptionEn', 'descriptionBn'] as const
export type TextField = (typeof TEXT_FIELDS)[number]
/** A category's target when it becomes a new category (otherwise: an existing category's id). */
export const NEW_CATEGORY = 'new'
/** Shape caps for a stored or posted draft. The menu rules themselves live in apply.ts. */
export const DRAFT_LIMITS = {
  categories: 50,
  dishes: 200,
  groups: MAX_GROUPS,
  options: MAX_OPTIONS,
  notes: 20,
  text: 1000,
} as const

const text = z.string().max(DRAFT_LIMITS.text)
const auto = z.array(z.enum(TEXT_FIELDS)).max(TEXT_FIELDS.length)
const flag = z.enum(['unreadable', 'unsure']).nullable()

export const draftOptionSchema = z.object({
  key: text,
  nameEn: text,
  nameBn: text,
  priceDelta: text,
  printed: text,
  flag,
  auto,
})
export const draftGroupSchema = z.object({
  key: text,
  nameEn: text,
  nameBn: text,
  minSelect: text,
  maxSelect: text,
  auto,
  options: z.array(draftOptionSchema).max(DRAFT_LIMITS.options),
})
export const draftDishSchema = z.object({
  key: text,
  nameEn: text,
  nameBn: text,
  descriptionEn: text,
  descriptionBn: text,
  price: text,
  printed: text,
  flag,
  auto,
  groups: z.array(draftGroupSchema).max(DRAFT_LIMITS.groups),
})
export const draftCategorySchema = z.object({
  key: text,
  nameEn: text,
  nameBn: text,
  auto,
  target: text,
  dishes: z.array(draftDishSchema).max(DRAFT_LIMITS.dishes),
})
export const reviewDraftSchema = z.object({
  version: z.literal(1),
  categories: z.array(draftCategorySchema).max(DRAFT_LIMITS.categories),
  notes: z.array(text).max(DRAFT_LIMITS.notes),
})

export type PriceFlag = 'unreadable' | 'unsure'
export type DraftOption = z.infer<typeof draftOptionSchema>
export type DraftGroup = z.infer<typeof draftGroupSchema>
export type DraftDish = z.infer<typeof draftDishSchema>
export type DraftCategory = z.infer<typeof draftCategorySchema>
export type ReviewDraft = z.infer<typeof reviewDraftSchema>

/** Line breaks and runs of spaces from the photo become one space; capped so the draft always fits its schema. */
function clean(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, DRAFT_LIMITS.text)
}

/** The fields the reader wrote itself (translated or transliterated), in TEXT_FIELDS order. */
function autoFields(fields: [TextField, string, TextSource][]): TextField[] {
  return fields.filter(([, value, source]) => source !== 'printed' && clean(value) !== '').map(([field]) => field)
}

/** The reader's price → taka text for the form, flagged unless every digit was clear. Unreadable is never guessed. */
export function readPrice(price: ExtractedPrice): { value: string; flag: PriceFlag | null } {
  if (price.confidence === 'unreadable' || price.taka === null || !Number.isFinite(price.taka) || price.taka < 0) {
    return { value: '', flag: 'unreadable' }
  }
  const poisha = parseTaka(String(price.taka))
  if (poisha === null) return { value: '', flag: 'unreadable' }
  return { value: takaAmount(poisha), flag: price.confidence === 'unsure' ? 'unsure' : null }
}

function choices(value: number): string {
  return String(Number.isFinite(value) ? Math.round(value) : 0)
}

function toOption(option: ExtractedOption, key: string): DraftOption {
  const price = readPrice(option.extra_price)
  return {
    key,
    nameEn: clean(option.name_en),
    nameBn: clean(option.name_bn),
    priceDelta: price.value,
    printed: clean(option.extra_price.text),
    flag: price.flag,
    auto: autoFields([
      ['nameEn', option.name_en, option.name_en_source],
      ['nameBn', option.name_bn, option.name_bn_source],
    ]),
  }
}

function toGroup(group: ExtractedGroup, key: string): DraftGroup {
  return {
    key,
    nameEn: clean(group.name_en),
    nameBn: clean(group.name_bn),
    minSelect: choices(group.min_choices),
    maxSelect: choices(group.max_choices),
    auto: autoFields([
      ['nameEn', group.name_en, group.name_en_source],
      ['nameBn', group.name_bn, group.name_bn_source],
    ]),
    options: group.options.slice(0, DRAFT_LIMITS.options).map((option, i) => toOption(option, `${key}-o${i}`)),
  }
}

function toDish(dish: ExtractedDish, key: string): DraftDish {
  const price = readPrice(dish.price)
  return {
    key,
    nameEn: clean(dish.name_en),
    nameBn: clean(dish.name_bn),
    descriptionEn: clean(dish.description_en),
    descriptionBn: clean(dish.description_bn),
    price: price.value,
    printed: clean(dish.price.text),
    flag: price.flag,
    auto: autoFields([
      ['nameEn', dish.name_en, dish.name_en_source],
      ['nameBn', dish.name_bn, dish.name_bn_source],
      ['descriptionEn', dish.description_en, dish.description_en_source],
      ['descriptionBn', dish.description_bn, dish.description_bn_source],
    ]),
    groups: dish.option_groups
      .slice(0, DRAFT_LIMITS.groups)
      .map((group, i) => toGroup(group, `${key}-g${i}`))
      .filter((group) => group.options.length > 0),
  }
}

/** The reader's answer → the review document. Nameless dishes and categories left without dishes are dropped. */
export function toReviewDraft(menu: ExtractedMenu): ReviewDraft {
  const categories: DraftCategory[] = []
  menu.categories.slice(0, DRAFT_LIMITS.categories).forEach((category, ci) => {
    const key = `c${ci}`
    const dishes = category.dishes
      .slice(0, DRAFT_LIMITS.dishes)
      .map((dish, di) => toDish(dish, `${key}-d${di}`))
      .filter((dish) => dish.nameEn !== '' || dish.nameBn !== '')
    if (dishes.length === 0) return
    categories.push({
      key,
      nameEn: clean(category.name_en),
      nameBn: clean(category.name_bn),
      auto: autoFields([
        ['nameEn', category.name_en, category.name_en_source],
        ['nameBn', category.name_bn, category.name_bn_source],
      ]),
      target: NEW_CATEGORY,
      dishes,
    })
  })
  const notes = menu.notes.map(clean).filter((note) => note !== '').slice(0, DRAFT_LIMITS.notes)
  return { version: 1, categories, notes }
}

export function countDishes(draft: ReviewDraft): number {
  return draft.categories.reduce((sum, category) => sum + category.dishes.length, 0)
}

/** Dish and option prices still flagged (unreadable or unsure). */
export function countFlags(draft: ReviewDraft): number {
  let flags = 0
  for (const category of draft.categories) {
    for (const dish of category.dishes) {
      if (dish.flag) flags += 1
      for (const group of dish.groups) flags += group.options.filter((option) => option.flag).length
    }
  }
  return flags
}
