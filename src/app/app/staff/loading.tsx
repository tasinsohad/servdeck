import { Bone } from '@/components/skeleton'
import { StaffLoadingShell } from '@/components/staff-loading-shell'

export default function StaffListLoading() {
  return (
    <StaffLoadingShell className="max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <Bone className="h-3.5 w-20" />
          <Bone className="h-8 w-40" />
          <Bone className="h-4 w-80 max-w-full" />
        </div>
        <Bone className="h-10 w-40 rounded-lg" />
      </div>
      <div className="card divide-y divide-line">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="flex items-center justify-between gap-4 px-5 py-4">
            <Bone className="h-5 w-32" />
            <Bone className="h-5 w-28" />
            <Bone className="h-5 w-16" />
            <Bone className="h-5 w-16" />
            <Bone className="h-9 w-28 rounded-lg" />
          </div>
        ))}
      </div>
    </StaffLoadingShell>
  )
}
