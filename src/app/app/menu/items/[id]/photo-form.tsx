'use client'

import Image from 'next/image'
import { useActionState } from 'react'
import { removeDishPhoto, uploadDishPhoto } from './actions'
import { ImageIcon } from '@/components/icons'
import { Field } from '@/components/field'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import { useImageSizeGuard } from '@/components/use-image-size-guard'
import type { FormState } from '@/lib/forms'

type Props = { dishId: string; dishName: string; photoUrl: string | null }

export function PhotoForm({ dishId, dishName, photoUrl }: Props) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(uploadDishPhoto.bind(null, dishId), {})
  const guard = useImageSizeGuard()
  return (
    <div className="space-y-4">
      {photoUrl ? (
        <Image
          src={photoUrl}
          alt={`Photo of ${dishName}`}
          width={160}
          height={160}
          className="h-40 w-40 rounded-lg border border-line object-cover"
        />
      ) : (
        <div className="flex items-center gap-3">
          <span aria-hidden className="flex h-16 w-16 items-center justify-center rounded-lg border border-dashed border-neutral-300 bg-mist text-muted">
            <ImageIcon className="h-6 w-6" />
          </span>
          <p className="text-sm text-neutral-600">No photo yet.</p>
        </div>
      )}
      <form action={formAction} onSubmit={guard.onSubmit} className="flex flex-wrap items-end gap-3">
        <Field label="Dish photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp" className="text-sm" {...guard.inputProps} />
        <button disabled={pending} className="btn-action">Upload photo</button>
      </form>
      <p className="text-sm text-muted">JPEG, PNG or WebP, up to 4 MB. A square photo looks best.</p>
      <FormMessage state={guard.error ? { error: guard.error } : state} />
      {photoUrl && <RemovePhotoForm dishId={dishId} />}
    </div>
  )
}

function RemovePhotoForm({ dishId }: { dishId: string }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(removeDishPhoto.bind(null, dishId), {})
  return (
    <form action={formAction} className="space-y-2">
      <ConfirmSubmit message="Remove this photo?" className="btn-danger" disabled={pending}>Remove photo</ConfirmSubmit>
      {/* Success removes the photo (and this form); only a failure needs words. */}
      {state.error && <FormMessage state={{ error: state.error }} />}
    </form>
  )
}
