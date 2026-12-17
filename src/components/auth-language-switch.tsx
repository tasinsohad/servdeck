'use client'

import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import type { Lang } from '@/lib/i18n'
import { banglaEnabled } from '@/lib/languages'
import { setAuthLanguage } from '@/app/language-actions'

/** English / Bangla on the sign-in pages; nothing when Bangla is not offered (languages.ts). */
export function AuthLanguageSwitch({ lang }: { lang: Lang }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  if (!banglaEnabled()) return null
  const choose = (next: Lang) =>
    startTransition(async () => {
      await setAuthLanguage(next)
      router.refresh()
    })
  return (
    <div role="group" aria-label="Language / ভাষা" className="mb-4 flex justify-center gap-1 text-sm">
      {(['en', 'bn'] as const).map((option) => (
        <button
          key={option}
          type="button"
          disabled={pending}
          aria-pressed={lang === option}
          onClick={() => choose(option)}
          className={`rounded-md px-2.5 py-1 font-medium ${lang === option ? 'bg-ink text-white' : 'text-neutral-600 hover:bg-mist'}`}
        >
          {option === 'en' ? 'English' : 'বাংলা'}
        </button>
      ))}
    </div>
  )
}
