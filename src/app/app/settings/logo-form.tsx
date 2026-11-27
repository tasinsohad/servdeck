'use client'

import Image from 'next/image'
import { useActionState } from 'react'
import { removeLogo, uploadLogo } from './actions'
import { ImageIcon } from '@/components/icons'
import { Field } from '@/components/field'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import { useImageSizeGuard } from '@/components/use-image-size-guard'
import type { FormState } from '@/lib/forms'

export function LogoForm({ restaurantName, logoUrl }: { restaurantName: string; logoUrl: string | null }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(uploadLogo, {})
  const [removeState, removeAction, removing] = useActionState<FormState, FormData>(removeLogo, {})
  const guard = useImageSizeGuard()
  return (
    <div className="space-y-4">
      {logoUrl ? (
        <Image
          src={logoUrl}
          alt={`${restaurantName} logo`}
          width={96}
          height={96}
          className="h-24 w-24 rounded-lg border border-line object-contain"
        />
      ) : (
        <div className="flex items-center gap-3">
          <span aria-hidden className="flex h-16 w-16 items-center justify-center rounded-lg border border-dashed border-neutral-300 bg-mist text-muted">
            <ImageIcon className="h-6 w-6" />
          </span>
          <p className="text-sm text-neutral-600">No logo yet.</p>
        </div>
      )}
      <form action={formAction} onSubmit={guard.onSubmit} className="flex flex-wrap items-end gap-3">
        <Field label="Logo image" name="logo" type="file" accept="image/jpeg,image/png,image/webp" className="text-sm" {...guard.inputProps} />
        <button disabled={pending} className="btn-action">Upload logo</button>
      </form>
      <p className="text-sm text-muted">JPEG, PNG or WebP, up to 4 MB. A square logo looks best.</p>
      <FormMessage state={guard.error ? { error: guard.error } : state} />
      {logoUrl && (
        <form action={removeAction}>
          <ConfirmSubmit message="Remove the logo?" disabled={removing} className="btn-danger">Remove logo</ConfirmSubmit>
        </form>
      )}
      {/* Outside the form above, which disappears once the logo is gone. */}
      <FormMessage state={removeState} />
    </div>
  )
}
