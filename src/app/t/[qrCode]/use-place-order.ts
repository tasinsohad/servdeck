import { useState } from 'react'
import { serializeCart, type Cart } from '@/lib/menu/cart'
import type { LineProblem } from '@/lib/orders/build'
import { newRequestId, pendingRequestKey, requestIdFor } from '@/lib/orders/request'
import { readCartRaw, writeCartRaw } from './cart-store'
import { placeCounterOrder, type CounterOrderError } from './counter-actions'
import { placeOrder } from './order-actions'

export type OrderFailure = CounterOrderError | 'network'

type State = { placing: boolean; failure: OrderFailure | null; problems: LineProblem[] }

type PlacedOutcome = { orderId: string; parcelNo?: number; token?: string }

type Handlers = {
  /** The order went through (or had already gone through): empty the cart and show My table (or the parcel page). */
  onPlaced: (outcome: PlacedOutcome) => void
  /** The page is out of date (ordering paused or the code stopped working): re-render it. */
  onStale: () => void
  mode?: 'table' | 'takeaway'
}

/**
 * Submits the cart. The request id is stored with the exact cart it was made for, so pressing Place order
 * again after a lost response (same cart) returns the order that already went through.
 */
export function usePlaceOrder(qrCode: string, { onPlaced, onStale, mode = 'table' }: Handlers) {
  const [state, setState] = useState<State>({ placing: false, failure: null, problems: [] })

  async function submit(cart: Cart, customer?: { name: string; phone: string }) {
    if (state.placing) return
    const key = pendingRequestKey(mode === 'takeaway' ? `counter:${qrCode}` : qrCode)
    const pending = requestIdFor(readCartRaw(key), serializeCart(cart), newRequestId)
    writeCartRaw(key, JSON.stringify(pending))
    setState({ placing: true, failure: null, problems: [] })

    let result:
      | Awaited<ReturnType<typeof placeOrder>>
      | Awaited<ReturnType<typeof placeCounterOrder>>
    try {
      result =
        mode === 'takeaway'
          ? await placeCounterOrder(qrCode, pending.requestId, customer ?? { name: '', phone: '' }, cart.lines)
          : await placeOrder(qrCode, pending.requestId, cart.lines)
    } catch {
      setState({ placing: false, failure: 'network', problems: [] })
      return
    }
    if (result.ok) {
      writeCartRaw(key, '')
      onPlaced(result) // stays "placing" while the page changes
      return
    }
    setState({ placing: false, failure: result.error, problems: result.problems ?? [] })
    if (result.error === 'paused' || result.error === 'inactive' || result.error === 'locked') onStale()
  }

  /** Forgets the last failure and its per-line problems (the cart changed or the panel closed). */
  function reset() {
    setState((prev) => (prev.placing || (prev.failure === null && prev.problems.length === 0) ? prev : { placing: false, failure: null, problems: [] }))
  }

  return { ...state, submit, reset }
}
