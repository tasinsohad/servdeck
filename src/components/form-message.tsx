'use client'

import type { FormState } from '@/lib/forms'
import { useMessage } from './staff-text'

export function FormMessage({ state }: { state: FormState }) {
  const message = useMessage()
  if (state.error) return <p role="alert" className="mt-1 text-sm font-medium text-red-700">{message(state.error)}</p>
  if (state.message) return <p role="status" className="mt-1 text-sm font-medium text-brand-strong">{message(state.message)}</p>
  return null
}
