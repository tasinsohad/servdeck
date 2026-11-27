'use client'

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { EllipsisIcon } from '@/components/icons'
import { initialFocusIndex } from '@/lib/menu-focus'
import { placePopover } from '@/lib/popover'

/** Class for a plain item (a button) inside an OverflowMenu. */
export const menuItemClass =
  'flex min-h-11 w-full items-center px-4 py-2 text-left text-sm font-medium text-ink transition-colors hover:bg-mist disabled:cursor-not-allowed disabled:opacity-50'
/** Class for a destructive item: red, and put it last after a MenuDivider. */
export const menuItemDangerClass =
  'menu-danger flex min-h-11 w-full items-center px-4 py-2 text-left text-sm font-medium text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50'

export function MenuDivider() {
  return <hr className="my-1 border-line" />
}

const ITEMS = 'button:not(:disabled), a[href]'

/**
 * The "⋯" button on a row and the small popover list of the less frequent actions. A disclosure, not a role=menu:
 * the items are the row's ordinary buttons and forms. Escape and an outside click close it; focus moves to the first
 * item on open and back to the button on Escape or after choosing an item; arrow keys move between items.
 * The popover stays mounted while closed (hidden) so a form keeps working while its action runs, and is placed with
 * position: fixed so a scrolling table or card never clips it, and it never leaves the viewport.
 */
export function OverflowMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const popover = useRef<HTMLDivElement>(null)
  const popoverId = useId()
  const triggerId = useId()

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false)
    if (returnFocus) trigger.current?.focus()
  }, [])

  // Position next to the button, then focus the first item (before paint, so there is no flash in the wrong place).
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
    // Never focus a destructive item automatically: the first safe one, else the panel (arrows and Tab still work).
    const items = Array.from(pop.querySelectorAll<HTMLElement>(ITEMS))
    const index = initialFocusIndex(
      items.map((item) => ({ disabled: false, destructive: item.classList.contains('menu-danger') })),
    )
    ;(index === null ? pop : items[index]).focus({ preventScroll: true })
  }, [open])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close(false)
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') close(true)
    }
    // The popover is fixed, so it would drift away from its button when the page moves.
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

  const onPopoverKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab') {
      close(true) // the default Tab then moves on from the button
      return
    }
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End']
    if (!keys.includes(event.key)) return
    const items = Array.from(popover.current?.querySelectorAll<HTMLElement>(ITEMS) ?? [])
    if (items.length === 0) return
    event.preventDefault()
    const current = items.indexOf(document.activeElement as HTMLElement)
    const next =
      event.key === 'Home' ? 0
      : event.key === 'End' ? items.length - 1
      : event.key === 'ArrowDown' ? (current + 1) % items.length
      : (current - 1 + items.length) % items.length
    items[next].focus({ preventScroll: true })
  }

  return (
    <div ref={root} className="relative inline-block">
      <button
        ref={trigger}
        id={triggerId}
        type="button"
        aria-label={label}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={popoverId}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault()
            setOpen(true)
          }
        }}
        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-line bg-white text-neutral-600 shadow-sm transition-colors hover:bg-mist aria-expanded:bg-mist"
      >
        <EllipsisIcon className="h-5 w-5" />
      </button>
      <div
        ref={popover}
        id={popoverId}
        role="group"
        aria-label={label}
        aria-labelledby={triggerId}
        tabIndex={-1}
        hidden={!open}
        onKeyDown={onPopoverKeyDown}
        // Choosing an item closes the list; its form still submits.
        onClick={(event) => {
          if ((event.target as HTMLElement).closest(ITEMS)) close(true)
        }}
        className="fixed z-30 outline-none w-52 max-w-[calc(100vw-1rem)] rounded-lg border border-line bg-white py-1 shadow-lg"
      >
        {children}
      </div>
    </div>
  )
}
