import Link from 'next/link'
import { Logo } from '@/components/logo'
import { AppDownload } from '@/components/app-download'
import { MobileEntryRedirect } from '@/components/mobile-entry-redirect'
import { BellIcon, FlameIcon, QrIcon } from '@/components/icons'

const FEATURES = [
  {
    Icon: QrIcon,
    title: 'Scan, browse, order',
    body: 'Every table gets its own QR code. Guests see your menu and order from their phone, no app needed.',
  },
  {
    Icon: FlameIcon,
    title: 'A live kitchen board',
    body: 'Orders reach the kitchen the moment they are placed. Accept with a time, mark ready, and the table sees the countdown.',
  },
  {
    Icon: BellIcon,
    title: 'One-tap waiter calls',
    body: 'Guests call a waiter, ask for the bill or water. Waiters on shift get it on their phone and take it with one tap.',
  },
]

export default function Home() {
  return (
    <div className="min-h-screen">
      <MobileEntryRedirect />
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <Logo />
        <Link href="/login" className="btn-secondary">Log in</Link>
      </header>
      <main className="mx-auto max-w-6xl px-4 sm:px-6">
        <section className="py-16 sm:py-24">
          <p className="chip bg-brand-tint text-brand-strong">For dine-in restaurants and cafés</p>
          <h1 className="mt-4 max-w-3xl text-4xl font-semibold tracking-tight text-ink sm:text-5xl">
            QR table ordering that runs your floor.
          </h1>
          <p className="mt-5 max-w-2xl text-lg text-neutral-600">
            Customers scan a QR code on the table, order from their phone and call a waiter with one tap. Your kitchen
            and waiters see everything live.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/signup" className="btn">Create your restaurant</Link>
            <Link href="/login" className="btn-secondary min-h-10 px-4">Log in</Link>
            <a href="#app" className="btn-secondary min-h-10 px-4">Get the app</a>
          </div>
        </section>
        <section aria-label="Features" className="grid gap-4 pb-4 sm:grid-cols-3">
          {FEATURES.map(({ Icon, title, body }) => (
            <article key={title} className="card p-6">
              <span className="grid h-10 w-10 place-items-center rounded-lg bg-mist text-ink">
                <Icon className="h-5 w-5" />
              </span>
              <h2 className="mt-4 font-semibold">{title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-neutral-600">{body}</p>
            </article>
          ))}
        </section>
        <AppDownload lang="en" className="mb-20" />
      </main>
      <footer className="border-t border-line py-6 text-center text-xs text-neutral-600">
        <Link href="/terms" className="font-medium text-brand underline-offset-4 hover:underline">
          Terms &amp; Privacy
        </Link>
      </footer>
    </div>
  )
}
