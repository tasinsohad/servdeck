'use client'

import Image from 'next/image'
import { useActionState } from 'react'
import { removeDishPhoto, uploadDishPhoto } from './actions'
import { ImageIcon } from '@/components/icons'
import { PhotoPicker } from '@/components/photo-picker'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { useT } from '@/components/staff-text'
import { FormMessage } from '@/components/form-message'
import { useImageSizeGuard } from '@/components/use-image-size-guard'
import type { FormState } from '@/lib/forms'
import { DISH_PHOTO } from '@/lib/images'

type Props = { dishId: string; dishName: string; photoUrl: string | null }

export function PhotoForm({ dishId, dishName, photoUrl }: Props) {
  const t = useT()
  const [state, formAction, pending] = useActionState<FormState, FormData>(uploadDishPhoto.bind(null, dishId), {})
  const guard = useImageSizeGuard()
  return (
    <div className="space-y-4">
      {photoUrl ? (
        <Image
          src={photoUrl}
          alt={t.menu.photoOf(dishName)}
          width={160}
          height={160}
          className="h-40 w-40 rounded-lg border border-line object-cover"
        />
      ) : (
        <div className="flex items-center gap-3">
          <span aria-hidden className="flex h-16 w-16 items-center justify-center rounded-lg border border-dashed border-neutral-300 bg-mist text-muted">
            <ImageIcon className="h-6 w-6" />
          </span>
          <p className="text-sm text-neutral-600">{t.menu.noPhotoYet}</p>
        </div>
      )}
      <form action={formAction} onSubmit={guard.onSubmit} className="space-y-3">
        <PhotoPicker label={photoUrl ? t.menu.newDishPhoto : t.menu.dishPhoto} name="photo" shrink={DISH_PHOTO} onReady={guard.check} />
        <button disabled={pending} className="btn-action">{t.menu.uploadPhoto}</button>
      </form>
      <p className="text-sm text-muted">{t.menu.photoFormHelp}</p>
      <FormMessage state={guard.error ? { error: guard.error } : state} />
      {photoUrl && <RemovePhotoForm dishId={dishId} />}
    </div>
  )
}

function RemovePhotoForm({ dishId }: { dishId: string }) {
  const t = useT()
  const [state, formAction, pending] = useActionState<FormState, FormData>(removeDishPhoto.bind(null, dishId), {})
  return (
    <form action={formAction} className="space-y-2">
      <ConfirmSubmit message={t.menu.removePhotoConfirm} className="btn-danger" disabled={pending}>
        {t.menu.removePhoto}
      </ConfirmSubmit>
      {/* Success removes the photo (and this form); only a failure needs words. */}
      {state.error && <FormMessage state={{ error: state.error }} />}
    </form>
  )
}
