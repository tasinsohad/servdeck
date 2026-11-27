// The Servdeck mark: a cloche on a serving deck with a QR finder square in the dome (docs/design/logo/).

type Tone = 'dark' | 'light'

const TONES: Record<Tone, { mark: string; cut: string; centre: string; word: string }> = {
  dark: { mark: '#0F172A', cut: '#FFFFFF', centre: '#047857', word: 'text-ink' },
  light: { mark: '#FFFFFF', cut: '#0F172A', centre: '#10B981', word: 'text-white' },
}

export function LogoMark({ tone = 'dark', className = 'h-7 w-7' }: { tone?: Tone; className?: string }) {
  const c = TONES[tone]
  return (
    <svg viewBox="0 12 100 72" className={className} aria-hidden focusable="false">
      <rect x="45" y="22" width="10" height="9" rx="3" fill={c.mark} />
      <path d="M16 64 C16 21, 84 21, 84 64 Z" fill={c.mark} />
      <rect x="10" y="69" width="80" height="10" rx="5" fill={c.mark} />
      <rect x="38" y="39" width="24" height="24" rx="4" fill={c.cut} />
      <rect x="41.5" y="42.5" width="17" height="17" rx="2.5" fill={c.mark} />
      <rect x="45" y="46" width="10" height="10" rx="1.5" fill={c.cut} />
      <rect x="47.5" y="48.5" width="5" height="5" rx="1" fill={c.centre} />
    </svg>
  )
}

/** Mark + "servdeck" wordmark. Decorative unless a label is given. */
export function Logo({ tone = 'dark', size = 'md' }: { tone?: Tone; size?: 'sm' | 'md' | 'lg' }) {
  const mark = { sm: 'h-5 w-6', md: 'h-7 w-8', lg: 'h-10 w-12' }[size]
  const word = { sm: 'text-base', md: 'text-xl', lg: 'text-3xl' }[size]
  return (
    <span className="inline-flex items-center gap-2">
      <LogoMark tone={tone} className={mark} />
      <span className={`${word} font-bold tracking-tight ${TONES[tone].word}`}>servdeck</span>
    </span>
  )
}
