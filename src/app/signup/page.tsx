import Link from 'next/link'
import { AuthShell } from '@/components/auth-shell'
import { AuthLanguageSwitch } from '@/components/auth-language-switch'
import { StaffTextProvider } from '@/components/staff-text'
import { staffText } from '@/lib/i18n/staff'
import { getAuthPageLang } from '@/lib/i18n/staff-server'
import { loadPublicSettings } from '@/lib/settings-server'
import { SignUpForm } from './signup-form'

export default async function SignUpPage() {
  const [settings, lang] = await Promise.all([loadPublicSettings(), getAuthPageLang()])
  const t = staffText(lang)
  return (
    <StaffTextProvider lang={lang}>
      {settings.signupsOpen ? (
        <SignUpForm lang={lang} />
      ) : (
        <AuthShell
          title={t.auth.signupsPausedTitle}
          subtitle={t.auth.signupsPausedSubtitle}
          footer={
            <>
              {t.auth.haveAccount}{' '}
              <Link href="/login" className="font-medium text-brand underline-offset-4 hover:underline">
                {t.auth.logIn}
              </Link>
            </>
          }
        >
          <AuthLanguageSwitch lang={lang} />
          <p className="text-sm text-neutral-600">{t.auth.signupsPausedBody}</p>
        </AuthShell>
      )}
    </StaffTextProvider>
  )
}
