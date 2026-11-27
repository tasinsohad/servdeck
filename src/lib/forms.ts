import type { ZodError } from 'zod'

/** Text fields of a submitted form, handed back by a failed action so the form can show them again. */
export type FormValues = Record<string, string>

export type FormState = {
  error?: string
  message?: string
  values?: FormValues
  /** A suggested next step after success, e.g. the new dish's editor. */
  next?: { href: string; label: string }
}

export function firstIssue(error: ZodError): string {
  return error.issues[0]?.message ?? 'Invalid input'
}

/**
 * The submitted text fields (files and React's internal $ACTION_* fields are skipped).
 * Warning: this echoes every text field back to the client; never use it on forms with secrets (password/token fields).
 */
export function formValues(form: FormData): FormValues {
  const values: FormValues = {}
  for (const [key, value] of form.entries()) {
    if (typeof value === 'string' && !key.startsWith('$ACTION')) values[key] = value
  }
  return values
}

/** Reads the named text fields; a missing field or a file becomes ''. */
export function formFields<K extends string>(form: FormData, names: readonly K[]): Record<K, string> {
  const fields = {} as Record<K, string>
  for (const name of names) {
    const value = form.get(name)
    fields[name] = typeof value === 'string' ? value : ''
  }
  return fields
}

/**
 * React 19 resets uncontrolled forms after every action. Use as the form's `key`:
 * - a failed action returns `values`, the key changes, and the remounted form shows what was typed
 *   (inputs, textareas, checkboxes and selects alike, via `defaultValue={state.values?.x ?? initial.x}`);
 * - after a successful save the key follows `initial`, so the form remounts with the saved data.
 * Only return `values` on failure.
 */
export function formKey(state: FormState, initial?: unknown): string {
  return state.values ? `values:${JSON.stringify(state.values)}` : `initial:${JSON.stringify(initial ?? null)}`
}
