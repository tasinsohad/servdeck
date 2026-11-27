import Link from 'next/link'
import { AuthShell } from '@/components/auth-shell'
import { loadPublicSettings } from '@/lib/settings-server'
import { LoginForm } from './login-form'

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams
  const settings = await loadPublicSettings()
  return (
    <AuthShell
      title="Log in"
      subtitle="Managers use their email. Kitchen and waiter staff use their mobile number."
      footer={
        settings.signupsOpen ? (
          <>
            New restaurant?{' '}
            <Link href="/signup" className="font-medium text-brand underline-offset-4 hover:underline">
              Create an account
            </Link>
          </>
        ) : undefined
      }
    >
      {error === 'no-access' && (
        <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          This account doesn&apos;t have access to a restaurant. Ask your manager to check your staff account.
        </p>
      )}
      <LoginForm />
    </AuthShell>
  )
}
