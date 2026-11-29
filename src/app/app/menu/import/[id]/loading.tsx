import { Bone } from '@/components/skeleton'
import { StaffLoadingShell } from '@/components/staff-loading-shell'

export default function MenuImportStatusLoading() {
  return (
    <StaffLoadingShell className="max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <Bone className="h-3.5 w-24" />
          <Bone className="h-8 w-48" />
          <Bone className="h-4 w-72 max-w-full" />
        </div>
        <Bone className="h-10 w-28 rounded-lg" />
      </div>
      {[0, 1].map((card) => (
        <div key={card} className="card space-y-4 p-4 sm:p-6">
          <Bone className="h-10 w-full" />
          <div className="grid gap-3 sm:grid-cols-2">
            <Bone className="h-10 w-full" />
            <Bone className="h-10 w-full" />
          </div>
          <Bone className="h-10 w-40" />
        </div>
      ))}
    </StaffLoadingShell>
  )
}
