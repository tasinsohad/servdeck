'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ChartIcon, ScrollTextIcon, ShieldIcon, SlidersIcon, StoreIcon } from '@/components/icons'

const ITEMS = [
  { href: '/admin', label: 'Overview', Icon: ChartIcon },
  { href: '/admin/restaurants', label: 'Restaurants', Icon: StoreIcon },
  { href: '/admin/activity', label: 'Activity', Icon: ScrollTextIcon },
  { href: '/admin/audit', label: 'Audit log', Icon: ShieldIcon },
  { href: '/admin/settings', label: 'Settings', Icon: SlidersIcon },
] as const

function isActive(pathname: string, href: string) {
  return href === '/admin' ? pathname === '/admin' : pathname === href || pathname.startsWith(`${href}/`)
}

/** Vertical list in the dark sidebar on large screens, a scrolling strip under the header on phones. */
export function AdminNav() {
  const pathname = usePathname()
  return (
    <nav aria-label="Admin">
      <ul className="flex gap-1 overflow-x-auto px-3 py-2 lg:flex-col lg:overflow-visible lg:py-4">
        {ITEMS.map(({ href, label, Icon }) => {
          const active = isActive(pathname, href)
          return (
            <li key={href} className="shrink-0">
              <Link
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`relative flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-ink text-white lg:bg-white/10 lg:before:absolute lg:before:bottom-1.5 lg:before:left-0 lg:before:top-1.5 lg:before:w-1 lg:before:rounded-r lg:before:bg-emerald-500'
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
