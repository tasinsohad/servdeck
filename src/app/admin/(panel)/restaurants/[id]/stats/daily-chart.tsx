import { formatDay } from '@/lib/admin/format'
import { formatTaka } from '@/lib/money'

const WIDTH = 640
const HEIGHT = 180

export function DailyRevenueChart({
  days,
}: {
  days: { day: string; revenue: number; bills: number; orders: number }[]
}) {
  const maxRevenue = Math.max(1, ...days.map((d) => d.revenue))
  const slot = days.length > 0 ? WIDTH / days.length : WIDTH
  const barWidth = Math.max(2, slot * 0.72)
  const offset = (slot - barWidth) / 2
  const first = days[0]?.day
  const last = days[days.length - 1]?.day
  const totalRevenue = days.reduce((sum, d) => sum + d.revenue, 0)

  return (
    <figure className="mt-4">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT + 24}`}
        role="img"
        aria-label={`Daily revenue across ${days.length} days totalling ${formatTaka(totalRevenue)}`}
        className="h-auto w-full text-brand"
      >
        <line x1={0} x2={WIDTH} y1={HEIGHT + 0.5} y2={HEIGHT + 0.5} className="stroke-neutral-200" />
        {days.map((d, idx) => {
          const h = d.revenue > 0 ? Math.max(3, Math.round((d.revenue / maxRevenue) * (HEIGHT - 8))) : 0
          return (
            <rect
              key={d.day}
              x={Number((idx * slot + offset).toFixed(2))}
              y={HEIGHT - h}
              width={Number(barWidth.toFixed(2))}
              height={h}
              rx={2}
              className="fill-current"
            >
              <title>{`${formatDay(d.day)}: ${formatTaka(d.revenue)} · ${d.bills} bills · ${d.orders} orders`}</title>
            </rect>
          )
        })}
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
    </figure>
  )
}
