import { Bone } from '@/components/skeleton'
import { StaffLoadingShell } from '@/components/staff-loading-shell'

export default function StaffHomeLoading() {
  return (
    <StaffLoadingShell className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <Bone className="h-3.5 w-36" />
          <Bone className="h-8 w-32" />
        </div>
        <div className="flex gap-3">
          <Bone className="h-9 w-24 rounded-full" />
          <Bone className="h-10 w-36 rounded-lg" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="card space-y-3 p-5">
            <Bone className="h-3.5 w-24" />
            <Bone className="h-9 w-20" />
            <Bone className="h-3.5 w-32" />
          </div>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="card space-y-3 p-5">
          <Bone className="h-5 w-28" />
          <Bone className="h-12 w-full" />
          <Bone className="h-12 w-full" />
        </div>
        <div className="card space-y-3 p-5">
          <Bone className="h-5 w-32" />
          <Bone className="h-16 w-full" />
          <Bone className="h-10 w-full" />
        </div>
      </div>
    </StaffLoadingShell>
  )
}
