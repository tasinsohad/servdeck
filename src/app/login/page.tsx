import Link from 'next/link'
import { LoginForm } from './login-form'

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams
  return (
    <main className="mx-auto max-w-sm p-6">
      <h1 className="mb-6 text-2xl font-semibold">Log in</h1>
      {error === 'no-access' && (
        <p role="alert" className="mb-4 text-sm text-red-600">
          This account doesn&apos;t have access to a restaurant. Ask your manager to check your staff account.
        </p>
      )}
      <LoginForm />
      <p className="mt-4 text-sm">
        New restaurant? <Link href="/signup" className="underline">Create an account</Link>
      </p>
    </main>
  )
}
