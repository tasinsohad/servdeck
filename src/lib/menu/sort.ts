export type Direction = 'up' | 'down'

export function isDirection(value: unknown): value is Direction {
  return value === 'up' || value === 'down'
}

/** The new order after moving `id` one step; null when it is unknown or already at that end. */
export function moveInOrder(ids: readonly string[], id: string, direction: Direction): string[] | null {
  const from = ids.indexOf(id)
  if (from === -1) return null
  const to = direction === 'up' ? from - 1 : from + 1
  if (to < 0 || to >= ids.length) return null
  const next = [...ids]
  next[from] = ids[to]
  next[to] = ids[from]
  return next
}
