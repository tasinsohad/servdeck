import Link from 'next/link'
import { AuthShell } from '@/components/auth-shell'
import { loadPublicSettings } from '@/lib/settings-server'
import { SignUpForm } from './signup-form'

export default async function SignUpPage() {
  const settings = await loadPublicSettings()
  if (!settings.signupsOpen) {
    return (
      <AuthShell
        title="Sign-ups are paused"
        subtitle="We aren't taking new restaurants right now. Please check back soon."
        footer={
          <>
            Already have an account?{' '}
            <Link href="/login" className="font-medium text-brand underline-offset-4 hover:underline">
              Log in
            </Link>
          </>
        }
      >
        <p className="text-sm text-neutral-600">
          Expecting to join Servdeck? Contact the Servdeck team and we&apos;ll set you up.
        </p>
      </AuthShell>
    )
  }
  return <SignUpForm />
}
