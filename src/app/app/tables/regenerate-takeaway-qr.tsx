'use client'

import { useActionState } from 'react'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import { useT } from '@/components/staff-text'
import type { FormState } from '@/lib/forms'
import { regenerateTakeawayQr } from './actions'

/** New code for the counter: the old printed card stops working. */
export function RegenerateTakeawayQr() {
  const t = useT()
  const [state, action, pending] = useActionState<FormState, FormData>(regenerateTakeawayQr, {})
  return (
    <form action={action} className="space-y-2">
      <ConfirmSubmit message={t.tables.confirmNewTakeawayCode} disabled={pending} className="btn-secondary min-h-10">
        {t.tables.newTakeawayCode}
      </ConfirmSubmit>
      <FormMessage state={state} />
    </form>
  )
}
