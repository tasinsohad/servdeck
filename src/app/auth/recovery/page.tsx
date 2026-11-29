import type { Metadata } from 'next'
import { AuthShell } from '@/components/auth-shell'
import { AuthLanguageSwitch } from '@/components/auth-language-switch'
import { StaffTextProvider } from '@/components/staff-text'
import { safeNext } from '@/lib/auth/recovery'
import { staffText } from '@/lib/i18n/staff'
import { getAuthPageLang } from '@/lib/i18n/staff-server'
import type { Lang } from '@/lib/i18n'
import { RecoveryForm } from './recovery-form'

type Props = { searchParams: Promise<{ next?: string }> }

/** The admin panel stays English; only the staff variant follows the chosen language. */
async function recoveryLang(next: string): Promise<Lang> {
  return next === '/admin' ? 'en' : getAuthPageLang()
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const target = safeNext((await searchParams).next)
  const t = staffText(await recoveryLang(target))
  return { title: t.auth.recoveryTitle, robots: { index: false, follow: false } }
}

export default async function RecoveryPage({ searchParams }: Props) {
  const target = safeNext((await searchParams).next)
  const lang = await recoveryLang(target)
  const t = staffText(lang)
  return (
    <StaffTextProvider lang={lang}>
      <AuthShell title={t.auth.recoveryTitle}>
        {target !== '/admin' && <AuthLanguageSwitch lang={lang} />}
        <RecoveryForm next={target} />
      </AuthShell>
    </StaffTextProvider>
  )
}
