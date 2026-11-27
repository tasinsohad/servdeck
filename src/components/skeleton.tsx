/** A grey placeholder block for loading states (decorative). */
export function Bone({ className = '' }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-md bg-neutral-200/70 motion-reduce:animate-none ${className}`} />
}

/** Wraps a loading skeleton; screen readers hear "Loading…" once. */
export function LoadingShell({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div aria-busy="true" className={className}>
      <span className="sr-only">Loading…</span>
      {children}
    </div>
  )
}
