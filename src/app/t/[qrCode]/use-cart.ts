import { useMemo, useSyncExternalStore } from 'react'
import {
  addLine,
  cartStorageKey,
  emptyCart,
  parseCart,
  reconcileCart,
  removeLine,
  serializeCart,
  setLineQty,
  type Cart,
  type CartLine,
} from '@/lib/menu/cart'
import type { CustomerMenu } from '@/lib/menu/types'
import { readCartRaw, subscribeCart, writeCartRaw } from './cart-store'

/** The table's cart, always re-priced from the current menu. The server render sees an empty cart. */
export function useCart(qrCode: string, menu: CustomerMenu) {
  const key = cartStorageKey(qrCode)
  const raw = useSyncExternalStore(subscribeCart, () => readCartRaw(key), () => null)
  const reconciled = useMemo(() => reconcileCart(parseCart(raw), menu), [raw, menu])

  // Changes start from the reconciled cart, so lines the menu dropped are cleaned up on the next write.
  const save = (update: (cart: Cart) => Cart) => writeCartRaw(key, serializeCart(update(reconciled.cart)))

  return {
    ...reconciled,
    add: (line: CartLine) => save((cart) => addLine(cart, line)),
    setQty: (lineKey: string, qty: number) => save((cart) => setLineQty(cart, lineKey, qty)),
    remove: (lineKey: string) => save((cart) => removeLine(cart, lineKey)),
    clear: () => writeCartRaw(key, serializeCart(emptyCart())),
  }
}
