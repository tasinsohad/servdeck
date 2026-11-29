import type { Metadata } from 'next'
import { AuthShell } from '@/components/auth-shell'
import { AuthLanguageSwitch } from '@/components/auth-language-switch'
import { StaffTextProvider } from '@/components/staff-text'
import { safeNext } from '@/lib/auth/recovery'
import { staffText } from '@/lib/i18n/staff'
import { getAuthPageLang } from '@/lib/i18n/staff-server'
import { RecoveryForm } from './recovery-form'

export async function generateMetadata(): Promise<Metadata> {
  const t = staffText(await getAuthPageLang())
  return { title: t.auth.recoveryTitle, robots: { index: false, follow: false } }
}

export default async function RecoveryPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams
  const lang = await getAuthPageLang()
  const t = staffText(lang)
  return (
    <StaffTextProvider lang={lang}>
      <AuthShell title={t.auth.recoveryTitle}>
        <AuthLanguageSwitch lang={lang} />
        <RecoveryForm next={safeNext(next)} />
      </AuthShell>
    </StaffTextProvider>
  )
}
