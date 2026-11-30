import { describe, it, expect } from 'vitest'
import { DEFAULT_LAYOUT, PAGE_RULE, PRINT_LAYOUTS, layoutGrid, paginate, parseLayout, perPage } from '@/lib/qr/layouts'

describe('print layouts', () => {
  it('puts 1, 2, 4 or 6 cards on an A4 page', () => {
    expect(['a4-1', 'a4-2', 'a4-4', 'a4-6'].map((layout) => perPage(parseLayout(layout)))).toEqual([1, 2, 4, 6])
  })
  it('prints stickers at their real size in a grid that fits A4 (190 × 277 mm inside the margins)', () => {
    expect(layoutGrid('sticker-50')).toMatchObject({ cols: 3, rows: 5, cellW: 50, cellH: 50 })
    expect(layoutGrid('sticker-70')).toMatchObject({ cols: 2, rows: 3, cellW: 70, cellH: 70 })
    expect(layoutGrid('sticker-90')).toMatchObject({ cols: 2, rows: 2, cellW: 90, cellH: 90 })
    for (const layout of PRINT_LAYOUTS) {
      const grid = layoutGrid(layout)
      expect(grid.cols * grid.cellW + (grid.cols - 1) * grid.gap, layout).toBeLessThanOrEqual(190.001)
      expect(grid.rows * grid.cellH + (grid.rows - 1) * grid.gap, layout).toBeLessThanOrEqual(277.001)
    }
  })
  it('falls back to 4 a page for anything unknown', () => {
    expect(parseLayout('a3-9')).toBe(DEFAULT_LAYOUT)
    expect(parseLayout(undefined)).toBe('a4-4')
  })
  it('splits cards into pages', () => {
    expect(paginate([1, 2, 3, 4, 5, 6, 7], 'a4-6')).toEqual([[1, 2, 3, 4, 5, 6], [7]])
    expect(paginate([], 'a4-1')).toEqual([])
  })
  it('sets A4 with 10 mm margins', () => {
    expect(PAGE_RULE).toBe('@page { size: A4; margin: 10mm }')
  })
})
