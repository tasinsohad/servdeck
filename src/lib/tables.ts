export const MAX_TABLES_PER_BATCH = 100

export function nextTableLabels(existing: string[], count: number): string[] {
  if (!Number.isInteger(count) || count < 1 || count > MAX_TABLES_PER_BATCH) {
    throw new RangeError(`count must be a whole number from 1 to ${MAX_TABLES_PER_BATCH}`)
  }
  const highest = existing.reduce((max, label) => {
    const match = /^T(\d+)$/i.exec(label.trim())
    return match ? Math.max(max, Number(match[1])) : max
  }, 0)
  return Array.from({ length: count }, (_, i) => `T${highest + 1 + i}`)
}

export function sortByLabel<T extends { label: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
}
