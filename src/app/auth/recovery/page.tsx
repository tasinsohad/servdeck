import type { Metadata } from 'next'
import { AuthShell } from '@/components/auth-shell'
import { safeNext } from '@/lib/auth/recovery'
import { RecoveryForm } from './recovery-form'

export const metadata: Metadata = { title: 'Choose a new password', robots: { index: false, follow: false } }

export default async function RecoveryPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams
  return (
    <AuthShell title="Choose a new password">
      <RecoveryForm next={safeNext(next)} />
    </AuthShell>
  )
}
