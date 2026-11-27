import { setLanguage } from './actions'
import type { Lang } from '@/lib/i18n'

const BUTTON = 'min-h-8 min-w-9 rounded px-2 py-0.5 text-[11px] font-medium text-neutral-600 aria-pressed:bg-ink aria-pressed:font-semibold aria-pressed:text-white'

export function LanguageToggle({ lang, label }: { lang: Lang; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 items-center gap-0.5 rounded-md border border-line bg-mist p-0.5">
      <form action={setLanguage.bind(null, 'en')}>
        <button lang="en" aria-pressed={lang === 'en'} className={BUTTON}>EN</button>
      </form>
      <form action={setLanguage.bind(null, 'bn')}>
        <button lang="bn" aria-pressed={lang === 'bn'} className={BUTTON}>বাংলা</button>
      </form>
    </div>
  )
}
