import { Bone } from '@/components/skeleton'
import { StaffLoadingShell } from '@/components/staff-loading-shell'

export default function SetupTableLoading() {
  return (
    <StaffLoadingShell className="max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <Bone className="h-3.5 w-20" />
          <Bone className="h-8 w-36" />
          <Bone className="h-4 w-72 max-w-full" />
        </div>
        <div className="flex gap-2">
          <Bone className="h-10 w-32 rounded-lg" />
          <Bone className="h-10 w-36 rounded-lg" />
        </div>
      </div>
      {[0, 1].map((section) => (
        <div key={section} className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-4 sm:px-6">
            <Bone className="h-5 w-32" />
            <Bone className="h-9 w-20 rounded-lg" />
          </div>
          <div className="divide-y divide-line">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex items-center justify-between gap-4 px-4 py-4 sm:px-6">
                <Bone className="h-5 w-48" />
                <Bone className="h-5 w-20" />
                <Bone className="h-9 w-28 rounded-lg" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </StaffLoadingShell>
  )
}
