import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { AuthShell } from '@/components/auth-shell'
import { getAdminSession } from '@/lib/admin/auth'
import { createClient } from '@/lib/supabase/server'
import { adminLogOut } from '../actions'
import { AdminBadge } from '../../../(panel)/chips'
import { VerifyForm } from './verify-form'

export const metadata: Metadata = { title: 'Enter your code', robots: { index: false, follow: false } }

export default async function VerifyPage() {
  const session = await getAdminSession()
  if (!session) redirect('/admin/login')
  if (session.aal === 'aal2') redirect('/admin')
  const supabase = await createClient('own')
  const { data } = await supabase.auth.mfa.listFactors()
  if (!data || data.totp.length === 0) redirect('/admin/enroll')
  return (
    <AuthShell
      badge={<AdminBadge />}
      title="Enter your code"
      subtitle="Open your authenticator app and type the 6-digit code for Servdeck."
      footer={
        <form action={adminLogOut}>
          <button className="font-medium text-brand underline-offset-4 hover:underline">Use a different account</button>
        </form>
      }
    >
      <VerifyForm />
    </AuthShell>
  )
}
