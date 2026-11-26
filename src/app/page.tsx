import Link from 'next/link'

export default function Home() {
  return (
    <main className="mx-auto max-w-xl p-8">
      <h1 className="text-3xl font-bold">Servdeck</h1>
      <p className="mt-3 text-neutral-600">
        Customers scan a QR code on the table, order from their phone and call a waiter with one tap.
      </p>
      <div className="mt-6 flex gap-3">
        <Link href="/signup" className="btn">Create your restaurant</Link>
        <Link href="/login" className="btn-secondary">Log in</Link>
      </div>
    </main>
  )
}
