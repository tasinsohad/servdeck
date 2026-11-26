import type { MenuItem, MenuOption } from './types'

export const MAX_QTY = 20

/** False for a dish customers can never order: unavailable, or an option rule no selection can satisfy. */
export function isOrderable(item: MenuItem): boolean {
  if (!item.available) return false
  return item.groups.every(
    (group) => group.minSelect <= group.options.length && group.maxSelect >= group.minSelect,
  )
}

/** Chosen option ids per option group id. */
export type Selection = Record<string, string[]>

export type SelectionErrorReason = 'unknown_group' | 'unknown_option' | 'duplicate_option' | 'too_few' | 'too_many'
export type SelectionError = { groupId: string; reason: SelectionErrorReason }
export type SelectionResult = { ok: true; optionIds: string[] } | { ok: false; errors: SelectionError[] }

/** Checks a selection against the dish's option groups; on success returns the option ids in menu order. */
export function validateSelection(item: MenuItem, selection: Selection): SelectionResult {
  const errors: SelectionError[] = []
  const groupIds = new Set(item.groups.map((group) => group.id))
  for (const groupId of Object.keys(selection)) {
    if (!groupIds.has(groupId)) errors.push({ groupId, reason: 'unknown_group' })
  }

  const optionIds: string[] = []
  for (const group of item.groups) {
    const chosen = selection[group.id] ?? []
    if (!Array.isArray(chosen)) {
      errors.push({ groupId: group.id, reason: 'unknown_option' })
      continue
    }
    const valid = new Set(group.options.map((option) => option.id))
    if (chosen.some((id) => !valid.has(id))) errors.push({ groupId: group.id, reason: 'unknown_option' })
    else if (new Set(chosen).size !== chosen.length) errors.push({ groupId: group.id, reason: 'duplicate_option' })
    else if (chosen.length < group.minSelect) errors.push({ groupId: group.id, reason: 'too_few' })
    else if (chosen.length > group.maxSelect) errors.push({ groupId: group.id, reason: 'too_many' })
    else optionIds.push(...group.options.filter((option) => chosen.includes(option.id)).map((option) => option.id))
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, optionIds }
}

/** Rebuilds a selection from a flat list of option ids; null if any id is not on this dish. */
export function selectionFromOptionIds(item: MenuItem, optionIds: string[]): Selection | null {
  const selection: Selection = {}
  for (const id of optionIds) {
    const group = item.groups.find((g) => g.options.some((option) => option.id === id))
    if (!group) return null
    selection[group.id] = [...(selection[group.id] ?? []), id]
  }
  return selection
}

/** Dish price plus the chosen options' deltas, in poisha. */
export function unitPrice(item: MenuItem, optionIds: string[]): number {
  const deltas = new Map(item.groups.flatMap((group) => group.options.map((option) => [option.id, option.priceDelta] as const)))
  return optionIds.reduce((sum, id) => {
    const delta = deltas.get(id)
    if (delta === undefined) throw new Error(`Option ${id} does not belong to item ${item.id}`)
    return sum + delta
  }, item.price)
}

/** (dish price + Σ option deltas) × qty, in poisha. */
export function lineTotal(item: MenuItem, optionIds: string[], qty: number): number {
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
    throw new RangeError(`qty must be a whole number from 1 to ${MAX_QTY}`)
  }
  return unitPrice(item, optionIds) * qty
}

/** The chosen options, in menu order. */
export function optionsOf(item: MenuItem, optionIds: string[]): MenuOption[] {
  return item.groups.flatMap((group) => group.options).filter((option) => optionIds.includes(option.id))
}
