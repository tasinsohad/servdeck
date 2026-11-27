import { Bone, LoadingShell } from '@/components/skeleton'

// Shown instantly while a staff page loads; the sidebar and header stay usable.
export default function StaffLoading() {
  return (
    <LoadingShell className="space-y-6">
      <Bone className="h-8 w-48" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="card space-y-3 p-5">
            <Bone className="h-3 w-24" />
            <Bone className="h-7 w-16" />
          </div>
        ))}
      </div>
      <div className="card space-y-4 p-5">
        {[0, 1, 2, 3].map((i) => (
          <Bone key={i} className="h-10 w-full" />
        ))}
      </div>
    </LoadingShell>
  )
}
