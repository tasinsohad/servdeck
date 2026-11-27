import { signupBars } from '@/lib/admin/chart'
import { formatDay } from '@/lib/admin/format'

const WIDTH = 600
const HEIGHT = 160

/** One bar per day for the last 30 days, drawn on the server (no chart library). */
export function SignupsChart({ days }: { days: { day: string; count: number }[] }) {
  const { bars } = signupBars(days, WIDTH, HEIGHT)
  const total = days.reduce((sum, d) => sum + d.count, 0)
  const busiest = Math.max(0, ...days.map((d) => d.count))
  const first = days[0]?.day
  const last = days[days.length - 1]?.day
  return (
    <figure className="mt-4">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT + 24}`}
        role="img"
        aria-label={`${total} sign-ups in the last 30 days; the busiest day had ${busiest}.`}
        className="h-auto w-full text-brand"
      >
        <line x1={0} x2={WIDTH} y1={HEIGHT + 0.5} y2={HEIGHT + 0.5} className="stroke-neutral-200" />
        {bars.map((bar) => (
          <rect key={bar.day} x={bar.x} y={bar.y} width={bar.width} height={bar.height} rx={2} className="fill-current">
            <title>{`${formatDay(bar.day)}: ${bar.count}`}</title>
          </rect>
        ))}
        {first && (
          <text x={0} y={HEIGHT + 18} className="fill-neutral-500 text-[11px]">
            {formatDay(first)}
          </text>
        )}
        {last && (
          <text x={WIDTH} y={HEIGHT + 18} textAnchor="end" className="fill-neutral-500 text-[11px]">
            {formatDay(last)}
          </text>
        )}
      </svg>
      <table className="sr-only">
        <caption>Sign-ups per day, last 30 days</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Sign-ups</th>
          </tr>
        </thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.day}>
              <th scope="row">{formatDay(d.day)}</th>
              <td>{d.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <figcaption className="mt-2 text-xs tabular-nums text-neutral-500">
        Total {total} · busiest day {busiest}
      </figcaption>
    </figure>
  )
}
