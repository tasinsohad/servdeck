export type Box = { top: number; bottom: number; left: number; right: number }
export type Size = { width: number; height: number }

export type Placement = { top: number; left: number; side: 'below' | 'above' }

/**
 * Where to put a popover (position: fixed) next to its trigger so it stays inside the viewport.
 * It right-aligns with the trigger (clamped to the viewport) and opens below it, or above when there is no room below
 * and more room above.
 */
export function placePopover(trigger: Box, popover: Size, viewport: Size, gap = 4, margin = 8): Placement {
  const maxLeft = Math.max(margin, viewport.width - popover.width - margin)
  const left = Math.min(Math.max(trigger.right - popover.width, margin), maxLeft)

  const roomBelow = viewport.height - margin - (trigger.bottom + gap)
  const roomAbove = trigger.top - gap - margin
  const side = popover.height <= roomBelow || roomBelow >= roomAbove ? 'below' : 'above'
  const wanted = side === 'below' ? trigger.bottom + gap : trigger.top - gap - popover.height
  const maxTop = Math.max(margin, viewport.height - popover.height - margin)
  return { top: Math.min(Math.max(wanted, margin), maxTop), left, side }
}
