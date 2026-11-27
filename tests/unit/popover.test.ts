import { describe, expect, it } from 'vitest'
import { placePopover } from '@/lib/popover'

const viewport = { width: 390, height: 844 }
const menu = { width: 192, height: 120 }

describe('placePopover', () => {
  it('opens below the trigger, right-aligned with it', () => {
    const p = placePopover({ top: 100, bottom: 140, left: 300, right: 340 }, menu, viewport)
    expect(p).toEqual({ top: 144, left: 148, side: 'below' })
  })

  it('opens above when there is no room below', () => {
    const p = placePopover({ top: 780, bottom: 820, left: 300, right: 340 }, menu, viewport)
    expect(p.side).toBe('above')
    expect(p.top).toBe(780 - 4 - 120)
  })

  it('stays inside the viewport horizontally', () => {
    const near = placePopover({ top: 100, bottom: 140, left: 0, right: 40 }, menu, viewport)
    expect(near.left).toBe(8)
    const far = placePopover({ top: 100, bottom: 140, left: 370, right: 410 }, menu, viewport)
    expect(far.left).toBe(390 - 192 - 8)
  })

  it('clamps into the viewport when neither side has room', () => {
    const p = placePopover({ top: 20, bottom: 60, left: 300, right: 340 }, { width: 192, height: 120 }, { width: 390, height: 150 })
    expect(p.top).toBeGreaterThanOrEqual(8)
    expect(p.top + 120).toBeLessThanOrEqual(150 - 8 + 0.0001)
  })
})
