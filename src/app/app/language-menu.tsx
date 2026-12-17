'use client'

import { useTransition } from 'react'
import type { Lang } from '@/lib/i18n'
import { banglaEnabled } from '@/lib/languages'
import { useT } from '@/components/staff-text'
import { setMyLanguage } from './actions'

/** "Language: English / বাংলা / Restaurant default" for the signed-in staff member. */
export function LanguageMenu({ personal, restaurantDefault }: { personal: Lang | null; restaurantDefault: Lang }) {
  const t = useT()
  const [pending, startTransition] = useTransition()
  if (!banglaEnabled()) return null
  const value = personal ?? 'default'
  const defaultName = restaurantDefault === 'bn' ? t.account.bangla : t.account.english
  return (
    <label className="flex items-center gap-2 text-sm text-neutral-600">
      <span>{t.account.language}</span>
      <select
        className="input min-h-9 w-auto py-1"
        value={value}
        disabled={pending}
        onChange={(event) => {
          const choice = event.target.value as Lang | 'default'
          startTransition(async () => {
            await setMyLanguage(choice)
          })
        }}
      >
        <option value="en">{t.account.english}</option>
        <option value="bn">{t.account.bangla}</option>
        <option value="default">{t.account.restaurantDefault(defaultName)}</option>
      </select>
    </label>
  )
}
