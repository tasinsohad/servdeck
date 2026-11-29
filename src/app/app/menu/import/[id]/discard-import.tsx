'use client'

import { useActionState } from 'react'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import { useT } from '@/components/staff-text'
import type { FormState } from '@/lib/forms'
import { discardMenuImport } from '../actions'

/** "Discard import" for a draft the review screen cannot open (so it does not linger). */
export function DiscardImport({ importId }: { importId: string }) {
  const t = useT()
  const [state, action, pending] = useActionState<FormState, FormData>(discardMenuImport.bind(null, importId), {})
  return (
    <form action={action} className="space-y-2">
      <ConfirmSubmit
        message={t.import.discardConfirm}
        disabled={pending}
        className="btn-danger min-h-11"
      >
        {t.import.discardImport}
      </ConfirmSubmit>
      <FormMessage state={state} />
    </form>
  )
}
