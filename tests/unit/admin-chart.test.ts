import { describe, it, expect } from 'vitest'
import { signupBars } from '@/lib/admin/chart'

describe('signupBars', () => {
  it('scales bars to the busiest day and spaces them evenly', () => {
    const { bars, max } = signupBars(
      [
        { day: '2026-11-28', count: 0 },
        { day: '2026-11-29', count: 2 },
        { day: '2026-11-30', count: 4 },
      ],
      300,
      100,
    )
    expect(max).toBe(4)
    expect(bars.map((b) => [b.x, b.width, b.height, b.y])).toEqual([
      [0, 98, 0, 100],
      [100, 98, 50, 50],
      [200, 98, 100, 0],
    ])
  })

  it('draws nothing tall for a month without sign-ups', () => {
    const { bars, max } = signupBars([{ day: '2026-11-30', count: 0 }], 30, 100)
    expect(max).toBe(1)
    expect(bars[0].height).toBe(0)
  })

  it('keeps a small day visible', () => {
    const { bars } = signupBars(
      [
        { day: '2026-11-29', count: 1 },
        { day: '2026-11-30', count: 200 },
      ],
      60,
      100,
    )
    expect(bars[0].height).toBe(2)
  })
})
