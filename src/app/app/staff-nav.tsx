'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { BellIcon, BookIcon, FlameIcon, HomeIcon, QrIcon, SlidersIcon, UsersIcon } from '@/components/icons'

export type NavKey = 'home' | 'kitchen' | 'live' | 'tables' | 'menu' | 'staff' | 'settings'

const ITEMS: Record<NavKey, { href: string; label: string; Icon: (p: { className?: string }) => React.ReactNode }> = {
  home: { href: '/app', label: 'Home', Icon: HomeIcon },
  kitchen: { href: '/app/kitchen', label: 'Kitchen', Icon: FlameIcon },
  live: { href: '/app/live', label: 'Live tables', Icon: BellIcon },
  tables: { href: '/app/tables', label: 'Tables', Icon: QrIcon },
  menu: { href: '/app/menu', label: 'Menu', Icon: BookIcon },
  staff: { href: '/app/staff', label: 'Staff', Icon: UsersIcon },
  settings: { href: '/app/settings', label: 'Settings', Icon: SlidersIcon },
}

function isActive(pathname: string, href: string) {
  return href === '/app' ? pathname === '/app' : pathname === href || pathname.startsWith(`${href}/`)
}

/**
 * The staff navigation: a vertical list in the dark sidebar on large screens, a scrolling tab strip under the
 * header on phones. The visible text is each link's accessible name.
 */
export function StaffNav({ items }: { items: NavKey[] }) {
  const pathname = usePathname()
  return (
    <nav aria-label="Main" className="print:hidden">
      <ul className="flex gap-1 overflow-x-auto px-3 py-2 lg:flex-col lg:overflow-visible lg:px-3 lg:py-4">
        {items.map((key) => {
          const { href, label, Icon } = ITEMS[key]
          const active = isActive(pathname, href)
          return (
            <li key={key} className="shrink-0">
              <Link
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-ink text-white lg:bg-white/10'
                    : 'text-neutral-600 hover:bg-mist hover:text-ink lg:text-neutral-300 lg:hover:bg-white/5 lg:hover:text-white'
                }`}
              >
                <Icon className="h-[18px] w-[18px]" />
                {label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
