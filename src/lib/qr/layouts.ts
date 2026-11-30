// How cards go on paper. Everything prints on A4 with 10 mm margins: whole cards 1, 2, 4 or 6 to a page, or square
// stickers of 50, 70 or 90 mm in a grid. A card keeps its proportions and is scaled to fit its cell.

export const PRINT_LAYOUTS = ['a4-1', 'a4-2', 'a4-4', 'a4-6', 'sticker-50', 'sticker-70', 'sticker-90'] as const
export type PrintLayout = (typeof PRINT_LAYOUTS)[number]
export const DEFAULT_LAYOUT: PrintLayout = 'a4-4'

const PAGE = { w: 210, h: 297, margin: 10 }
const STICKER_GAP = 4

export type Grid = { cols: number; rows: number; cellW: number; cellH: number; gap: number }

export function parseLayout(value: unknown): PrintLayout {
  return PRINT_LAYOUTS.includes(value as PrintLayout) ? (value as PrintLayout) : DEFAULT_LAYOUT
}

export function layoutGrid(layout: PrintLayout): Grid {
  const w = PAGE.w - 2 * PAGE.margin
  const h = PAGE.h - 2 * PAGE.margin
  if (layout.startsWith('sticker-')) {
    const size = Number(layout.slice('sticker-'.length))
    const fit = (room: number) => Math.floor((room + STICKER_GAP) / (size + STICKER_GAP))
    return { cols: fit(w), rows: fit(h), cellW: size, cellH: size, gap: STICKER_GAP }
  }
  const [cols, rows] = { 'a4-1': [1, 1], 'a4-2': [1, 2], 'a4-4': [2, 2], 'a4-6': [2, 3] }[layout as 'a4-1']
  const gap = cols * rows === 1 ? 0 : 6
  return { cols, rows, cellW: (w - (cols - 1) * gap) / cols, cellH: (h - (rows - 1) * gap) / rows, gap }
}

export function perPage(layout: PrintLayout): number {
  const grid = layoutGrid(layout)
  return grid.cols * grid.rows
}

/** Cards split into pages. */
export function paginate<T>(cards: T[], layout: PrintLayout): T[][] {
  const size = perPage(layout)
  const pages: T[][] = []
  for (let i = 0; i < cards.length; i += size) pages.push(cards.slice(i, i + size))
  return pages
}

/** The print page rule: A4 with the margins the grid assumes. */
export const PAGE_RULE = `@page { size: A4; margin: ${PAGE.margin}mm }`
