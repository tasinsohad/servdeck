'use client'

import Image from 'next/image'
import { useActionState } from 'react'
import { removeLogo, uploadLogo } from './actions'
import { ImageIcon } from '@/components/icons'
import { PhotoPicker } from '@/components/photo-picker'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import { useImageSizeGuard } from '@/components/use-image-size-guard'
import { useT } from '@/components/staff-text'
import type { FormState } from '@/lib/forms'
import { LOGO_IMAGE } from '@/lib/images'

export function LogoForm({ restaurantName, logoUrl }: { restaurantName: string; logoUrl: string | null }) {
  const t = useT()
  const [state, formAction, pending] = useActionState<FormState, FormData>(uploadLogo, {})
  const [removeState, removeAction, removing] = useActionState<FormState, FormData>(removeLogo, {})
  const guard = useImageSizeGuard()
  return (
    <div className="space-y-4">
      {logoUrl ? (
        <Image
          src={logoUrl}
          alt={t.common.logoAlt(restaurantName)}
          width={96}
          height={96}
          className="h-24 w-24 rounded-lg border border-line object-contain"
        />
      ) : (
        <div className="flex items-center gap-3">
          <span aria-hidden className="flex h-16 w-16 items-center justify-center rounded-lg border border-dashed border-neutral-300 bg-mist text-muted">
            <ImageIcon className="h-6 w-6" />
          </span>
          <p className="text-sm text-neutral-600">{t.settings.noLogo}</p>
        </div>
      )}
      <form action={formAction} onSubmit={guard.onSubmit} className="space-y-3">
        <PhotoPicker label={t.settings.logoImage} name="logo" shrink={LOGO_IMAGE} fit="contain" onReady={guard.check} />
        <button disabled={pending} className="btn-action">{t.settings.uploadLogo}</button>
      </form>
      <p className="text-sm text-muted">{t.settings.logoFileHint}</p>
      <FormMessage state={guard.error ? { error: guard.error } : state} />
      {logoUrl && (
        <form action={removeAction}>
          <ConfirmSubmit message={t.settings.removeLogoConfirm} disabled={removing} className="btn-danger">{t.settings.removeLogo}</ConfirmSubmit>
        </form>
      )}
      {/* Outside the form above, which disappears once the logo is gone. */}
      <FormMessage state={removeState} />
    </div>
  )
}
