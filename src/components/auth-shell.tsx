import Link from 'next/link'
import { Logo } from './logo'

/** Centered card for the sign-in and sign-up pages. */
export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string
  subtitle?: string
  children: React.ReactNode
  footer?: React.ReactNode
}) {
  return (
    <main className="flex min-h-screen flex-col items-center px-4 py-12 sm:justify-center">
      <Link href="/" aria-label="Servdeck home" className="mb-8">
        <Logo size="lg" />
      </Link>
      <div className="card w-full max-w-sm p-6 shadow-sm sm:p-8">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-neutral-500">{subtitle}</p>}
        <div className="mt-6">{children}</div>
      </div>
      {footer && <div className="mt-6 text-sm text-neutral-600">{footer}</div>}
    </main>
  )
}
