/** A grey placeholder block for loading states (decorative). */
export function Bone({ className = '' }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-md bg-neutral-200/70 motion-reduce:animate-none ${className}`} />
}

/** Wraps a loading skeleton; screen readers hear the label once. Server-safe: staff screens pass a translated label. */
export function LoadingShell({
  children,
  className = '',
  label = 'Loading…',
}: {
  children: React.ReactNode
  className?: string
  label?: string
}) {
  return (
    <div aria-busy="true" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  )
}
