'use client'

import { useActionState } from 'react'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import { discardMenuImport } from '../actions'

/** "Discard import" for a draft the review screen cannot open (so it does not linger). */
export function DiscardImport({ importId }: { importId: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(discardMenuImport.bind(null, importId), {})
  return (
    <form action={action} className="space-y-2">
      <ConfirmSubmit
        message="Discard this import? Nothing from it is added to your menu."
        disabled={pending}
        className="btn-danger min-h-11"
      >
        Discard import
      </ConfirmSubmit>
      <FormMessage state={state} />
    </form>
  )
}
