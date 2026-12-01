'use client'

import Link from 'next/link'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { PrinterIcon, SlidersIcon } from '@/components/icons'
import { useT } from '@/components/staff-text'
import type { StaffRole } from '@/lib/auth/staff'
import { placePopover } from '@/lib/popover'

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?'
}

/** Interactive profile pill in the staff header: opens quick access to personal/shift settings. */
export function ProfileMenu({ name, role }: { name: string; role: StaffRole }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const popover = useRef<HTMLDivElement>(null)
  const menuId = useId()

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false)
    if (returnFocus) trigger.current?.focus()
  }, [])

  useLayoutEffect(() => {
    const pop = popover.current
    const button = trigger.current
    if (!open || !pop || !button) return
    const place = placePopover(
      button.getBoundingClientRect(),
      { width: pop.offsetWidth, height: pop.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    )
    pop.style.top = `${place.top}px`
    pop.style.left = `${place.left}px`
  }, [open])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close(false)
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') close(true)
    }
    const onMove = () => close(false)
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('scroll', onMove, true)
    window.addEventListener('resize', onMove)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', onMove, true)
      window.removeEventListener('resize', onMove)
    }
  }, [open, close])

  return (
    <div ref={root} className="relative ml-auto">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={t.account.profileMenuLabel}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-10 items-center gap-2 rounded-full border border-transparent px-1.5 py-1 text-sm text-neutral-700 transition-colors hover:border-line hover:bg-mist"
      >
        <span className="grid h-8 w-8 place-items-center rounded-full bg-mist text-xs font-semibold text-ink" aria-hidden>
          {initialsOf(name)}
        </span>
        <span>
          {name} · {t.common.roles[role]}
        </span>
      </button>

      {open && (
        <div
          id={menuId}
          ref={popover}
          className="fixed z-50 min-w-52 rounded-xl border border-line bg-white py-1.5 shadow-lg"
        >
          <Link
            href="/app/account"
            onClick={() => close(false)}
            className="flex min-h-11 items-center gap-2.5 px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-mist"
          >
            <SlidersIcon className="h-4 w-4 text-neutral-500" />
            {t.account.mySettings}
          </Link>
          {role === 'manager' && (
            <Link
              href="/app/settings"
              onClick={() => close(false)}
              className="flex min-h-11 items-center gap-2.5 px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-mist"
            >
              <SlidersIcon className="h-4 w-4 text-neutral-500" />
              {t.account.restaurantSettings}
            </Link>
          )}
          <Link
            href="/app/printer"
            onClick={() => close(false)}
            className="flex min-h-11 items-center gap-2.5 px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-mist"
          >
            <PrinterIcon className="h-4 w-4 text-neutral-500" />
            {t.bill.printerLink}
          </Link>
        </div>
      )}
    </div>
  )
}
