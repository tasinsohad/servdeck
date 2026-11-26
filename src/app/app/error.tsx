'use client'

export default function StaffError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div role="alert" className="space-y-3">
      <p>Something went wrong. Please try again.</p>
      <button type="button" onClick={() => retry()} className="btn">Try again</button>
    </div>
  )
}
