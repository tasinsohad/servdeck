'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { BellIcon, BookIcon, FlameIcon, HomeIcon, MoreIcon, QrIcon, SlidersIcon, UsersIcon } from '@/components/icons'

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
 * The staff navigation: a vertical list in the dark sidebar on large screens, a bottom tab bar on phones (up to
 * three tabs and a "More" sheet for the rest). It is one landmark either way; the visible text is each link's name.
 */
export function StaffNav({ items }: { items: NavKey[] }) {
  const pathname = usePathname()
  const [moreOpen, setMoreOpen] = useState(false)
  const split = items.length > 4 ? 3 : items.length
  const primary = items.slice(0, split)
  const extra = items.slice(split)
  const extraActive = extra.some((key) => isActive(pathname, ITEMS[key].href))

  const link = (key: NavKey, bar: boolean) => {
    const { href, label, Icon } = ITEMS[key]
    const active = isActive(pathname, href)
    return (
      <li key={key} className={bar ? 'max-lg:flex-1' : ''}>
        <Link
          href={href}
          aria-current={active ? 'page' : undefined}
          onClick={() => setMoreOpen(false)}
          className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors max-lg:min-h-12 ${
            bar ? 'max-lg:flex-col max-lg:justify-center max-lg:gap-0.5 max-lg:px-1 max-lg:py-1 max-lg:text-[11px]' : ''
          } ${
            active
              ? 'text-brand-strong lg:bg-white/10 lg:text-white'
              : 'text-neutral-600 hover:bg-mist hover:text-ink lg:text-neutral-300 lg:hover:bg-white/5 lg:hover:text-white'
          }`}
        >
          <Icon className="h-[18px] w-[18px]" />
          {label}
        </Link>
      </li>
    )
  }

  return (
    <nav
      aria-label="Main"
      className="print:hidden max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-40 max-lg:border-t max-lg:border-line max-lg:bg-white max-lg:pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="flex gap-1 px-3 py-2 max-lg:items-stretch lg:flex-col lg:px-3 lg:py-4 lg:pb-0">
        {primary.map((key) => link(key, true))}
        {extra.length > 0 && (
          <li className="max-lg:flex-1 lg:hidden">
            <button
              type="button"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
              className={`flex min-h-12 w-full flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[11px] font-medium ${
                extraActive || moreOpen ? 'text-brand-strong' : 'text-neutral-600'
              }`}
            >
              <MoreIcon className="h-[18px] w-[18px]" />
              More
            </button>
          </li>
        )}
      </ul>
      {extra.length > 0 && (
        <ul
          className={`flex-col gap-1 px-3 pb-2 lg:flex lg:pt-0 max-lg:absolute max-lg:bottom-full max-lg:right-3 max-lg:mb-2 max-lg:w-48 max-lg:rounded-lg max-lg:border max-lg:border-line max-lg:bg-white max-lg:p-2 max-lg:shadow-lg ${
            moreOpen ? 'flex' : 'hidden'
          }`}
        >
          {extra.map((key) => link(key, false))}
        </ul>
      )}
    </nav>
  )
}
