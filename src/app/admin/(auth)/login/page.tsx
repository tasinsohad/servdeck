import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AuthShell } from '@/components/auth-shell'
import { getAdminSession } from '@/lib/admin/auth'
import { AdminLoginForm } from './login-form'

export const metadata: Metadata = { title: 'Servdeck admin', robots: { index: false, follow: false } }

export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams
  const session = await getAdminSession()
  if (session?.aal === 'aal2') redirect('/admin')
  return (
    <AuthShell
      title="Servdeck admin"
      subtitle="For the Servdeck team only."
      footer={
        <>
          Restaurant staff?{' '}
          <Link href="/login" className="font-medium text-brand underline-offset-4 hover:underline">
            Log in here
          </Link>
        </>
      }
    >
      {error === 'expired' && (
        <p role="alert" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Your admin session ended after 12 hours. Log in again.
        </p>
      )}
      <AdminLoginForm />
    </AuthShell>
  )
}
