'use client'

export default function AdminError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div role="alert" className="card space-y-3 p-4 sm:p-6">
      <p>Something went wrong loading this admin page. Please try again.</p>
      <button type="button" onClick={() => retry()} className="btn">Try again</button>
    </div>
  )
}
