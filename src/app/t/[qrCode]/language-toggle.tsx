import { setLanguage } from './actions'
import type { Lang } from '@/lib/i18n'

const BUTTON = 'px-3 py-1.5 aria-pressed:bg-neutral-900 aria-pressed:text-white'

export function LanguageToggle({ lang, label }: { lang: Lang; label: string }) {
  return (
    <div role="group" aria-label={label} className="ml-auto flex shrink-0 overflow-hidden rounded-full border text-sm">
      <form action={setLanguage.bind(null, 'en')}>
        <button lang="en" aria-pressed={lang === 'en'} className={BUTTON}>EN</button>
      </form>
      <form action={setLanguage.bind(null, 'bn')}>
        <button lang="bn" aria-pressed={lang === 'bn'} className={BUTTON}>বাংলা</button>
      </form>
    </div>
  )
}
