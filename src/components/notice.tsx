export function Notice({ title, body }: { title: string; body?: string }) {
  return (
    <main className="mx-auto max-w-md p-6 text-center">
      <h1 className="text-xl font-semibold">{title}</h1>
      {body && <p className="mt-2 text-neutral-600">{body}</p>}
    </main>
  )
}
