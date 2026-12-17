'use client'

import type { Lang } from '@/lib/i18n'
import { banglaEnabled } from '@/lib/languages'
import { useCustomerLang } from './lang-context'

const BUTTON = 'min-h-8 min-w-9 rounded px-2 py-0.5 text-[11px] font-medium text-neutral-600 aria-pressed:bg-ink aria-pressed:font-semibold aria-pressed:text-white'

/** English / Bangla for guests; nothing when Bangla is not offered (languages.ts). */
export function LanguageToggle({ lang: fallbackLang, label }: { lang: Lang; label: string }) {
  const ctx = useCustomerLang()
  if (!banglaEnabled()) return null
  const lang = ctx?.lang ?? fallbackLang
  const select = (next: Lang) => ctx?.setLang(next)
  return (
    <div role="group" aria-label={label} className="flex shrink-0 items-center gap-0.5 rounded-md border border-line bg-mist p-0.5">
      <button type="button" lang="en" aria-pressed={lang === 'en'} onClick={() => select('en')} className={BUTTON}>
        EN
      </button>
      <button type="button" lang="bn" aria-pressed={lang === 'bn'} onClick={() => select('bn')} className={BUTTON}>
        বাংলা
      </button>
    </div>
  )
}
