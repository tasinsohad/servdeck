import Link from 'next/link'
import { AuthShell } from '@/components/auth-shell'
import { AuthLanguageSwitch } from '@/components/auth-language-switch'
import { MobileLoginCleanup } from '@/components/mobile-login-cleanup'
import { StaffTextProvider } from '@/components/staff-text'
import { staffText } from '@/lib/i18n/staff'
import { getAuthPageLang } from '@/lib/i18n/staff-server'
import { loadPublicSettings } from '@/lib/settings-server'
import { LoginForm } from './login-form'

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams
  const [settings, lang] = await Promise.all([loadPublicSettings(), getAuthPageLang()])
  const t = staffText(lang)
  return (
    <StaffTextProvider lang={lang}>
      <AuthShell
        title={t.auth.logInTitle}
        subtitle={t.auth.logInSubtitle}
        footer={
          settings.signupsOpen ? (
            <>
              {t.auth.newRestaurant}{' '}
              <Link href="/signup" className="font-medium text-brand underline-offset-4 hover:underline">
                {t.auth.createAccount}
              </Link>
            </>
          ) : undefined
        }
      >
        <AuthLanguageSwitch lang={lang} />
        <MobileLoginCleanup />
        {error === 'no-access' && (
          <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {t.auth.noAccessError}
          </p>
        )}
        <LoginForm />
      </AuthShell>
    </StaffTextProvider>
  )
}
