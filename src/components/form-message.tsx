import type { FormState } from '@/lib/forms'

export function FormMessage({ state }: { state: FormState }) {
  if (state.error) return <p role="alert" className="mt-1 text-sm font-medium text-red-700">{state.error}</p>
  if (state.message) return <p role="status" className="mt-1 text-sm font-medium text-brand-strong">{state.message}</p>
  return null
}
