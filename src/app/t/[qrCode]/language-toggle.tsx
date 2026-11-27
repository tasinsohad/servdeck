import { setLanguage } from './actions'
import type { Lang } from '@/lib/i18n'

const BUTTON = 'min-h-9 min-w-11 rounded-full px-3 py-1 text-sm font-semibold text-neutral-600 aria-pressed:bg-ink aria-pressed:text-white'

export function LanguageToggle({ lang, label }: { lang: Lang; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 gap-0.5 rounded-full bg-mist p-0.5 text-sm">
      <form action={setLanguage.bind(null, 'en')}>
        <button lang="en" aria-pressed={lang === 'en'} className={BUTTON}>EN</button>
      </form>
      <form action={setLanguage.bind(null, 'bn')}>
        <button lang="bn" aria-pressed={lang === 'bn'} className={BUTTON}>বাংলা</button>
      </form>
    </div>
  )
}
