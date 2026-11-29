import { Bone } from '@/components/skeleton'
import { StaffLoadingShell } from '@/components/staff-loading-shell'

export default function LiveTablesLoading() {
  return (
    <StaffLoadingShell className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <Bone className="h-8 w-36" />
        <Bone className="h-7 w-24 rounded-full" />
      </div>
      <div className="space-y-3">
        <Bone className="h-5 w-24" />
        <div className="grid gap-3 md:grid-cols-2">
          {[0, 1].map((i) => (
            <div key={i} className="card space-y-3 p-4">
              <Bone className="h-6 w-40" />
              <Bone className="h-11 w-full rounded-lg" />
            </div>
          ))}
        </div>
      </div>
      <div className="space-y-3">
        <Bone className="h-5 w-28" />
        <div className="grid gap-3 md:grid-cols-2">
          {[0, 1].map((i) => (
            <div key={i} className="card space-y-3 p-4">
              <Bone className="h-10 w-full" />
              <Bone className="h-16 w-full" />
            </div>
          ))}
        </div>
      </div>
    </StaffLoadingShell>
  )
}
