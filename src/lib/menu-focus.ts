/** An item in an overflow menu, as far as the initial focus choice cares. */
export type MenuFocusItem = { disabled: boolean; destructive: boolean }

/**
 * The index of the item to focus when a menu opens: the first enabled item that is not destructive.
 * Returns null when there is none, so the caller focuses the panel itself; a destructive item
 * (Delete, Deactivate, Disable) must never receive focus automatically.
 */
export function initialFocusIndex(items: MenuFocusItem[]): number | null {
  const index = items.findIndex((item) => !item.disabled && !item.destructive)
  return index === -1 ? null : index
}
