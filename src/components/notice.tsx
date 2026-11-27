export function Notice({ title, body, lang }: { title: string; body?: string; lang?: string }) {
  return (
    <main lang={lang} className="mx-auto mt-10 max-w-md px-4 text-center">
      <div className="card p-6">
      <h1 className="text-xl font-semibold text-ink">{title}</h1>
      {body && <p className="mt-2 text-neutral-600">{body}</p>}
      </div>
    </main>
  )
}
