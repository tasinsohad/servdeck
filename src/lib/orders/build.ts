import { z } from 'zod'
import type { CustomerMenu, MenuItem } from '@/lib/menu/types'
import {
  MAX_QTY,
  isOrderable,
  lineTotal,
  optionsOf,
  selectionFromOptionIds,
  unitPrice,
  validateSelection,
} from '@/lib/menu/pricing'
import { MAX_LINES, cleanNote, lineKey } from '@/lib/menu/cart'

export type LineProblemReason = 'gone' | 'unavailable' | 'options' | 'quantity'
/** Why one cart line cannot be ordered. `key` is the cart's lineKey, so the cart can show it on that line. */
export type LineProblem = { key: string; itemId: string; reason: LineProblemReason }

export type OrderOptionSnapshot = { id: string; nameEn: string; nameBn: string; priceDelta: number }
/** One element of place_order()'s p_lines. Prices are poisha computed here, never by the browser. */
export type OrderLinePayload = {
  itemId: string
  nameEn: string
  nameBn: string
  unitPrice: number
  qty: number
  note: string
  options: OrderOptionSnapshot[]
}
export type BuiltLine = { key: string; payload: OrderLinePayload; lineTotal: number }

export type BuildResult =
  | { ok: true; lines: BuiltLine[]; total: number }
  | { ok: false; reason: 'invalid' }
  | { ok: false; reason: 'lines'; problems: LineProblem[] }

// What the browser sends: the cart lines (no prices). Anything else is ignored.
const submittedLines = z
  .array(
    z.object({
      itemId: z.string().min(1).max(64),
      optionIds: z.array(z.string().min(1).max(64)).max(50),
      qty: z.number(),
      note: z.string().max(2000),
    }),
  )
  .min(1)
  .max(MAX_LINES)

type MergedLine = { key: string; itemId: string; optionIds: string[]; note: string; qty: number; qtyOk: boolean }

/** A submitted line's own quantity must be a whole number from 1 to MAX_QTY, checked before any merge. */
function qtyWithinLimits(qty: number): boolean {
  return Number.isInteger(qty) && qty >= 1 && qty <= MAX_QTY
}

/**
 * Turns submitted cart lines into priced order lines from the current menu. Unlike reconcileCart it
 * never drops a line: any line the menu cannot serve fails the whole order with a reason per line.
 */
export function buildOrder(menu: Pick<CustomerMenu, 'categories'>, input: unknown): BuildResult {
  const parsed = submittedLines.safeParse(input)
  if (!parsed.success) return { ok: false, reason: 'invalid' }

  // Same dish + same options (any order) + same note = one line.
  const merged = new Map<string, MergedLine>()
  for (const line of parsed.data) {
    const note = cleanNote(line.note)
    const key = lineKey({ itemId: line.itemId, optionIds: line.optionIds, note })
    const existing = merged.get(key)
    const qtyOk = qtyWithinLimits(line.qty)
    if (existing) {
      existing.qty += line.qty
      existing.qtyOk = existing.qtyOk && qtyOk
    } else {
      merged.set(key, { key, itemId: line.itemId, optionIds: line.optionIds, note, qty: line.qty, qtyOk })
    }
  }

  const items = new Map(menu.categories.flatMap((category) => category.items.map((item) => [item.id, item] as const)))
  const lines: BuiltLine[] = []
  const problems: LineProblem[] = []
  for (const line of merged.values()) {
    const result = priceLine(items.get(line.itemId), line)
    if ('reason' in result) problems.push({ key: line.key, itemId: line.itemId, reason: result.reason })
    else lines.push(result)
  }
  if (problems.length > 0) return { ok: false, reason: 'lines', problems }
  return { ok: true, lines, total: lines.reduce((sum, line) => sum + line.lineTotal, 0) }
}

function priceLine(item: MenuItem | undefined, line: MergedLine): BuiltLine | { reason: LineProblemReason } {
  if (!item) return { reason: 'gone' }
  if (!isOrderable(item)) return { reason: 'unavailable' }
  // validateSelection always runs before unitPrice, which throws on an option of another dish.
  const selection = selectionFromOptionIds(item, line.optionIds)
  const checked = selection ? validateSelection(item, selection) : null
  if (!checked || !checked.ok) return { reason: 'options' }
  // A bad submitted line, or a merged total over the limit, fails the key instead of being absorbed.
  if (!line.qtyOk || !qtyWithinLimits(line.qty)) return { reason: 'quantity' }

  const optionIds = checked.optionIds
  return {
    key: line.key,
    lineTotal: lineTotal(item, optionIds, line.qty),
    payload: {
      itemId: item.id,
      nameEn: item.nameEn,
      nameBn: item.nameBn,
      unitPrice: unitPrice(item, optionIds),
      qty: line.qty,
      note: line.note,
      options: optionsOf(item, optionIds).map(({ id, nameEn, nameBn, priceDelta }) => ({ id, nameEn, nameBn, priceDelta })),
    },
  }
}

/** A built order as the takeaway and staff order RPCs take it: ids, quantities and notes. They price it themselves. */
export function rpcLines(lines: BuiltLine[]): { itemId: string; optionIds: string[]; qty: number; note: string }[] {
  return lines.map(({ payload }) => ({
    itemId: payload.itemId,
    optionIds: payload.options.map((option) => option.id),
    qty: payload.qty,
    note: payload.note,
  }))
}
