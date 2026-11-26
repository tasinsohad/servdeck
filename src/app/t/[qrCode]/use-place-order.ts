import { useState } from 'react'
import { serializeCart, type Cart } from '@/lib/menu/cart'
import type { LineProblem } from '@/lib/orders/build'
import type { PlaceOrderError } from '@/lib/orders/errors'
import { newRequestId, pendingRequestKey, requestIdFor } from '@/lib/orders/request'
import { readCartRaw, writeCartRaw } from './cart-store'
import { placeOrder } from './order-actions'

export type OrderFailure = PlaceOrderError | 'network'

type State = { placing: boolean; failure: OrderFailure | null; problems: LineProblem[] }

type Handlers = {
  /** The order went through (or had already gone through): empty the cart and show My table. */
  onPlaced: () => void
  /** The page is out of date (ordering paused or the code stopped working): re-render it. */
  onStale: () => void
}

/**
 * Submits the cart. The request id is stored with the exact cart it was made for, so pressing Place order
 * again after a lost response (same cart) returns the order that already went through.
 */
export function usePlaceOrder(qrCode: string, { onPlaced, onStale }: Handlers) {
  const [state, setState] = useState<State>({ placing: false, failure: null, problems: [] })

  async function submit(cart: Cart) {
    if (state.placing) return
    const key = pendingRequestKey(qrCode)
    const pending = requestIdFor(readCartRaw(key), serializeCart(cart), newRequestId)
    writeCartRaw(key, JSON.stringify(pending))
    setState({ placing: true, failure: null, problems: [] })

    let result: Awaited<ReturnType<typeof placeOrder>>
    try {
      result = await placeOrder(qrCode, pending.requestId, cart.lines)
    } catch {
      setState({ placing: false, failure: 'network', problems: [] })
      return
    }
    if (result.ok) {
      writeCartRaw(key, '')
      onPlaced() // stays "placing" while the page changes
      return
    }
    setState({ placing: false, failure: result.error, problems: result.problems ?? [] })
    if (result.error === 'paused' || result.error === 'inactive') onStale()
  }

  /** Forgets the last failure and its per-line problems (the cart changed or the panel closed). */
  function reset() {
    setState((prev) => (prev.placing || (prev.failure === null && prev.problems.length === 0) ? prev : { placing: false, failure: null, problems: [] }))
  }

  return { ...state, submit, reset }
}
