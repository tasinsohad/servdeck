'use client'

import { useActionState } from 'react'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import { openRestaurantAccount } from './account-actions'

type Props = { restaurantId: string; restaurantName: string; /** Small, for a table row. */ compact?: boolean }

/** Opens this restaurant's staff app with everything its owner can do. */
export function OpenAccountButton({ restaurantId, restaurantName, compact = false }: Props) {
  const [state, action, pending] = useActionState<FormState, FormData>(openRestaurantAccount.bind(null, restaurantId), {})
  return (
    <form action={action}>
      <button
        disabled={pending}
        aria-label={`Manage ${restaurantName}'s account`}
        className={compact ? 'text-sm font-medium text-brand hover:underline disabled:opacity-60' : 'btn'}
      >
        {pending ? 'Opening…' : 'Manage account'}
      </button>
      <FormMessage state={state} />
    </form>
  )
}
