import { z } from 'zod'
import type { CustomerMenu, MenuItem, MenuOption } from './types'
import { MAX_QTY, isOrderable, lineTotal, optionsOf, selectionFromOptionIds, unitPrice, validateSelection } from './pricing'

export const MAX_NOTE = 140
export const MAX_LINES = 50

/** What the browser stores. Never prices: those always come from the current menu. */
export type CartLine = { itemId: string; optionIds: string[]; qty: number; note: string }
export type Cart = { version: 1; lines: CartLine[] }

export type PricedLine = CartLine & {
  key: string
  item: MenuItem
  options: MenuOption[]
  unitPrice: number
  lineTotal: number
}

export type ReconciledCart = {
  /** The cart without the dropped lines (write this back on the next change). */
  cart: Cart
  lines: PricedLine[]
  total: number
  count: number
  /** How many stored lines no longer match the menu. */
  dropped: number
}

/** A fresh, mutable empty cart. Use this when you need one you may change. */
export function emptyCart(): Cart {
  return { version: 1, lines: [] }
}

/** A frozen empty cart for comparisons and defaults; parseCart never returns it. */
export const EMPTY_CART: Cart = Object.freeze({
  version: 1,
  lines: Object.freeze([]) as unknown as CartLine[],
})

export function cartStorageKey(qrCode: string): string {
  return `servdeck:cart:${qrCode}`
}

/** Trims, then truncates by code point (never splits an emoji), then trims again. */
export function cleanNote(note: string): string {
  return Array.from(note.trim()).slice(0, MAX_NOTE).join('').trim()
}

function clampQty(qty: number): number {
  if (!Number.isFinite(qty)) return 1
  return Math.min(MAX_QTY, Math.max(1, Math.trunc(qty)))
}

/** Same dish + same options (any order) + same note = same line. */
export function lineKey(line: Pick<CartLine, 'itemId' | 'optionIds' | 'note'>): string {
  return `${line.itemId}|${[...line.optionIds].sort().join(',')}|${cleanNote(line.note)}`
}

export function addLine(cart: Cart, line: CartLine): Cart {
  const incoming: CartLine = { ...line, note: cleanNote(line.note), qty: clampQty(line.qty) }
  const key = lineKey(incoming)
  const existing = cart.lines.find((l) => lineKey(l) === key)
  if (existing) {
    return {
      ...cart,
      lines: cart.lines.map((l) => (l === existing ? { ...l, qty: clampQty(l.qty + incoming.qty) } : l)),
    }
  }
  if (cart.lines.length >= MAX_LINES) return cart
  return { ...cart, lines: [...cart.lines, incoming] }
}

export function removeLine(cart: Cart, key: string): Cart {
  return { ...cart, lines: cart.lines.filter((l) => lineKey(l) !== key) }
}

export function setLineQty(cart: Cart, key: string, qty: number): Cart {
  if (qty < 1) return removeLine(cart, key)
  return { ...cart, lines: cart.lines.map((l) => (lineKey(l) === key ? { ...l, qty: clampQty(qty) } : l)) }
}

export function serializeCart(cart: Cart): string {
  return JSON.stringify(cart)
}

const storedLine = z.object({
  itemId: z.string().min(1).max(64),
  optionIds: z.array(z.string().min(1).max(64)).max(50),
  qty: z.number().int().min(1),
  note: z.string().max(2000),
})
const storedCart = z.object({ version: z.literal(1), lines: z.array(z.unknown()).max(MAX_LINES) })

/** Whatever is in storage → a well-formed cart (bad JSON or an old format → empty; bad lines → skipped). */
export function parseCart(raw: string | null | undefined): Cart {
  if (!raw) return emptyCart()
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return emptyCart()
  }
  const parsed = storedCart.safeParse(json)
  if (!parsed.success) return emptyCart()
  const lines: CartLine[] = []
  for (const candidate of parsed.data.lines) {
    const line = storedLine.safeParse(candidate)
    if (line.success) {
      lines.push({ itemId: line.data.itemId, optionIds: line.data.optionIds, qty: clampQty(line.data.qty), note: cleanNote(line.data.note) })
    }
  }
  return { version: 1, lines }
}

/** Re-prices a stored cart from the current menu and drops lines the menu can no longer serve. */
export function reconcileCart(cart: Cart, menu: Pick<CustomerMenu, 'categories'>): ReconciledCart {
  const items = new Map(menu.categories.flatMap((category) => category.items.map((item) => [item.id, item] as const)))
  const lines: PricedLine[] = []
  let dropped = 0
  for (const line of cart.lines) {
    const item = items.get(line.itemId)
    if (!item || !isOrderable(item)) {
      dropped += 1
      continue
    }
    const selection = selectionFromOptionIds(item, line.optionIds)
    const checked = selection ? validateSelection(item, selection) : null
    if (!checked || !checked.ok) {
      dropped += 1
      continue
    }
    const qty = clampQty(line.qty)
    const note = cleanNote(line.note)
    const optionIds = checked.optionIds
    lines.push({
      itemId: item.id,
      optionIds,
      qty,
      note,
      key: lineKey({ itemId: item.id, optionIds, note }),
      item,
      options: optionsOf(item, optionIds),
      unitPrice: unitPrice(item, optionIds),
      lineTotal: lineTotal(item, optionIds, qty),
    })
  }
  return {
    cart: { version: 1, lines: lines.map(({ itemId, optionIds, qty, note }) => ({ itemId, optionIds, qty, note })) },
    lines,
    total: lines.reduce((sum, line) => sum + line.lineTotal, 0),
    count: lines.reduce((sum, line) => sum + line.qty, 0),
    dropped,
  }
}
