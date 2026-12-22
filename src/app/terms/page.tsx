import type { Metadata } from 'next'
import Link from 'next/link'
import { Logo } from '@/components/logo'

export const metadata: Metadata = {
  title: 'Terms & Privacy',
}

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="border-b border-line bg-white px-6 py-4">
        <div className="mx-auto flex max-w-3xl items-center justify-between">
          <Link href="/">
            <Logo />
          </Link>
          <div className="flex gap-3 text-sm">
            <Link href="/login" className="font-medium text-brand hover:underline">
              Log in
            </Link>
            <Link href="/signup" className="font-medium text-ink hover:underline">
              Create restaurant
            </Link>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-8 px-6 py-10">
        <div>
          <h1 className="page-title">Terms &amp; Privacy</h1>
          <p className="mt-2 text-sm text-neutral-600">
            How Servdeck records operational activity and product usage for restaurant safety and support.
          </p>
        </div>

        <section className="card space-y-3 p-6 shadow-sm">
          <h2 className="text-base font-semibold text-ink">Operational activity log</h2>
          <p className="text-sm leading-relaxed text-neutral-600">
            Servdeck records what is done on restaurant accounts — including order placements, kitchen status
            changes, printed tickets and bills, discounts, payments, menu edits, table QR changes, staff access
            updates, and account sign-ins and sign-outs — along with the signed-in staff account and general device
            category (for example, Android phone or Mac computer).
          </p>
          <p className="text-sm leading-relaxed text-neutral-600">
            Detailed operational activity entries are retained for <strong>2 years</strong> so restaurants and Servdeck
            support can trace order history, resolve billing questions, and prevent misuse.
          </p>
        </section>

        <section className="card space-y-3 p-6 shadow-sm">
          <h2 className="text-base font-semibold text-ink">Support access to your account</h2>
          <p className="text-sm leading-relaxed text-neutral-600">
            To set up your restaurant or help with a problem, an authorised Servdeck administrator can open your
            restaurant&apos;s account and make changes in it. Each access is recorded, ends after at most 4 hours, and
            the changes are logged under the administrator&apos;s name. Your password is never shown to us.
          </p>
        </section>

        <section className="card space-y-3 p-6 shadow-sm">
          <h2 className="text-base font-semibold text-ink">App usage &amp; quality telemetry</h2>
          <p className="text-sm leading-relaxed text-neutral-600">
            Servdeck measures which screens are opened, which buttons are tapped, printer successes or failures, and
            application errors so we can improve reliability and performance. Raw form input values, passwords,
            keystrokes, guest names, phone numbers, and IP addresses are never recorded in usage events.
          </p>
          <p className="text-sm leading-relaxed text-neutral-600">
            Raw usage events are kept for <strong>180 days</strong> and rolled up into non-identifying daily totals.
          </p>
        </section>

        <section className="card space-y-3 p-6 shadow-sm">
          <h2 className="text-base font-semibold text-ink">Guest privacy</h2>
          <p className="text-sm leading-relaxed text-neutral-600">
            Guests scanning a table or takeaway QR code do not create an account and no third-party analytics or
            advertising trackers are loaded on Servdeck pages.
          </p>
        </section>
      </main>
    </div>
  )
}
