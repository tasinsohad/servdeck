'use client'

import { useState, type ChangeEvent, type FormEvent } from 'react'
import { IMAGE_ERRORS, MAX_IMAGE_BYTES } from '@/lib/images'

/**
 * Browser-side size check for image uploads: files over the limit never reach the server
 * (Next rejects over-size action bodies with a raw 413 before the action runs).
 * Spread `inputProps` on the file input (or pass `check` to PhotoPicker's onReady) and `onSubmit` to the form;
 * show `error` next to the form.
 */
export function useImageSizeGuard() {
  const [tooBig, setTooBig] = useState(false)
  const isTooBig = (input: HTMLInputElement | null) =>
    Array.from(input?.files ?? []).some((file) => file.size > MAX_IMAGE_BYTES)
  return {
    error: tooBig ? IMAGE_ERRORS.tooBig : undefined,
    inputProps: { onChange: (event: ChangeEvent<HTMLInputElement>) => setTooBig(isTooBig(event.currentTarget)) },
    /** Re-checks the input once PhotoPicker has put the (shrunk) photo in it. */
    check: (input: HTMLInputElement) => setTooBig(isTooBig(input)),
    onSubmit: (event: FormEvent<HTMLFormElement>) => {
      const input = event.currentTarget.querySelector<HTMLInputElement>('input[type="file"]')
      if (isTooBig(input)) {
        event.preventDefault()
        setTooBig(true)
      }
    },
  }
}
