import { isOrderable } from './pricing'
import type { MenuItem } from './types'

/** An option group as the manager's menu list knows it: its rules and how many options it has. */
export type ManagerDishGroup = { minSelect: number; maxSelect: number; optionCount: number }
export type ManagerDish = { id: string; name_en: string; price: number; available: boolean; groups: ManagerDishGroup[] }

/**
 * True for an available dish customers still can't order: a required option group has fewer options than it
 * asks for. Uses the customer menu's own rule (isOrderable), so the two screens always agree.
 */
export function needsOptions(dish: ManagerDish): boolean {
  if (!dish.available) return false
  const item: MenuItem = {
    id: dish.id,
    nameEn: dish.name_en,
    nameBn: '',
    descriptionEn: '',
    descriptionBn: '',
    price: dish.price,
    photoPath: null,
    available: true,
    groups: dish.groups.map((group, index) => ({
      id: `group-${index}`,
      nameEn: '',
      nameBn: '',
      minSelect: group.minSelect,
      maxSelect: group.maxSelect,
      options: Array.from({ length: group.optionCount }, (_, n) => ({
        id: `option-${index}-${n}`,
        nameEn: '',
        nameBn: '',
        priceDelta: 0,
      })),
    })),
  }
  return !isOrderable(item)
}
