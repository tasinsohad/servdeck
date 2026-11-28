import {
  NEW_CATEGORY,
  type DraftCategory,
  type DraftDish,
  type DraftGroup,
  type DraftOption,
  type ReviewDraft,
  type TextField,
} from './draft'

// Pure edits of the review document; each returns a new draft and leaves the old one untouched. Editing a text field
// clears its "auto-translated" mark, editing a price clears its flag, and removing the last dish of a category (or
// the last option of a group) removes that category (or group) too.

type CategoryPatch = Partial<Pick<DraftCategory, 'nameEn' | 'nameBn' | 'target'>>
type DishPatch = Partial<Pick<DraftDish, TextField | 'price'>>
type GroupPatch = Partial<Pick<DraftGroup, 'nameEn' | 'nameBn' | 'minSelect' | 'maxSelect'>>
type OptionPatch = Partial<Pick<DraftOption, 'nameEn' | 'nameBn' | 'priceDelta'>>

function compact<T>(items: (T | null)[]): T[] {
  return items.filter((item): item is T => item !== null)
}

/** The item's auto-translated marks, minus the fields this patch writes. */
function untouched(item: { auto: TextField[] }, patch: object): TextField[] {
  return item.auto.filter((field) => !Object.hasOwn(patch, field))
}

function mapCategories(draft: ReviewDraft, change: (category: DraftCategory) => DraftCategory | null): ReviewDraft {
  return { ...draft, categories: compact(draft.categories.map(change)).filter((c) => c.dishes.length > 0) }
}

function mapDishes(draft: ReviewDraft, change: (dish: DraftDish) => DraftDish | null): ReviewDraft {
  return mapCategories(draft, (category) => ({ ...category, dishes: compact(category.dishes.map(change)) }))
}

function mapGroups(draft: ReviewDraft, change: (group: DraftGroup) => DraftGroup | null): ReviewDraft {
  return mapDishes(draft, (dish) => ({
    ...dish,
    groups: compact(dish.groups.map(change)).filter((group) => group.options.length > 0),
  }))
}

function mapOptions(draft: ReviewDraft, change: (option: DraftOption) => DraftOption | null): ReviewDraft {
  return mapGroups(draft, (group) => ({ ...group, options: compact(group.options.map(change)) }))
}

export function editCategory(draft: ReviewDraft, key: string, patch: CategoryPatch): ReviewDraft {
  return mapCategories(draft, (c) => (c.key === key ? { ...c, ...patch, auto: untouched(c, patch) } : c))
}

export function removeCategory(draft: ReviewDraft, key: string): ReviewDraft {
  return mapCategories(draft, (c) => (c.key === key ? null : c))
}

export function editDish(draft: ReviewDraft, key: string, patch: DishPatch): ReviewDraft {
  return mapDishes(draft, (d) =>
    d.key === key
      ? { ...d, ...patch, auto: untouched(d, patch), flag: Object.hasOwn(patch, 'price') ? null : d.flag }
      : d,
  )
}

/** "Price is right": the manager checked the reader's price against the menu. */
export function confirmDishPrice(draft: ReviewDraft, key: string): ReviewDraft {
  return mapDishes(draft, (d) => (d.key === key ? { ...d, flag: null } : d))
}

export function removeDish(draft: ReviewDraft, key: string): ReviewDraft {
  return mapDishes(draft, (d) => (d.key === key ? null : d))
}

export function editGroup(draft: ReviewDraft, key: string, patch: GroupPatch): ReviewDraft {
  return mapGroups(draft, (g) => (g.key === key ? { ...g, ...patch, auto: untouched(g, patch) } : g))
}

export function removeGroup(draft: ReviewDraft, key: string): ReviewDraft {
  return mapGroups(draft, (g) => (g.key === key ? null : g))
}

export function editOption(draft: ReviewDraft, key: string, patch: OptionPatch): ReviewDraft {
  return mapOptions(draft, (o) =>
    o.key === key
      ? { ...o, ...patch, auto: untouched(o, patch), flag: Object.hasOwn(patch, 'priceDelta') ? null : o.flag }
      : o,
  )
}

export function confirmOptionPrice(draft: ReviewDraft, key: string): ReviewDraft {
  return mapOptions(draft, (o) => (o.key === key ? { ...o, flag: null } : o))
}

export function removeOption(draft: ReviewDraft, key: string): ReviewDraft {
  return mapOptions(draft, (o) => (o.key === key ? null : o))
}

function sameName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().toLowerCase()
}

/** Points each new category at an existing one with the same English name (case and spacing ignored). */
export function withDefaultTargets(
  draft: ReviewDraft,
  existing: readonly { id: string; nameEn: string }[],
): ReviewDraft {
  const byName = new Map(existing.map((category) => [sameName(category.nameEn), category.id]))
  return {
    ...draft,
    categories: draft.categories.map((category) => {
      const match = byName.get(sameName(category.nameEn))
      return category.target === NEW_CATEGORY && match ? { ...category, target: match } : category
    }),
  }
}
