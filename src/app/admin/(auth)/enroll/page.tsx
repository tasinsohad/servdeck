import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { AuthShell } from '@/components/auth-shell'
import { getAdminSession } from '@/lib/admin/auth'
import { createClient } from '@/lib/supabase/server'
import { EnrollForm } from './enroll-form'

export const metadata: Metadata = { title: 'Turn on two-step login', robots: { index: false, follow: false } }

export default async function EnrollPage() {
  const session = await getAdminSession()
  if (!session) redirect('/admin/login')
  if (session.aal === 'aal2') redirect('/admin')
  const supabase = await createClient()
  const { data } = await supabase.auth.mfa.listFactors()
  if (data && data.totp.length > 0) redirect('/admin/login/verify')
  return (
    <AuthShell
      title="Turn on two-step login"
      subtitle="Servdeck admins sign in with a password and a 6-digit code from an authenticator app, such as Google Authenticator, Microsoft Authenticator or 1Password."
    >
      <EnrollForm />
    </AuthShell>
  )
}
