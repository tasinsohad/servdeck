export type Bar = { x: number; y: number; width: number; height: number; day: string; count: number }

const round = (n: number) => Math.round(n * 100) / 100

/**
 * Bars for a small SVG bar chart drawn on the server: one per day, evenly spaced across `width`, scaled so the
 * busiest day fills `height`. A non-empty day is at least 2 units tall so it never disappears.
 */
export function signupBars(
  days: { day: string; count: number }[],
  width: number,
  height: number,
  gap = 2,
): { bars: Bar[]; max: number } {
  const max = Math.max(1, ...days.map((d) => d.count))
  const slot = days.length > 0 ? width / days.length : width
  const barWidth = Math.max(1, slot - gap)
  const bars = days.map((d, i) => {
    const h = d.count === 0 ? 0 : Math.max(2, Math.round((d.count / max) * height))
    return { x: round(i * slot), y: height - h, width: round(barWidth), height: h, day: d.day, count: d.count }
  })
  return { bars, max }
}
