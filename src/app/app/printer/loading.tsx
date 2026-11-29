import { Bone } from '@/components/skeleton'
import { StaffLoadingShell } from '@/components/staff-loading-shell'

export default function PrinterLoading() {
  return (
    <StaffLoadingShell className="max-w-2xl space-y-6">
      <div className="space-y-2">
        <Bone className="h-3.5 w-20" />
        <Bone className="h-8 w-56" />
        <Bone className="h-4 w-72" />
      </div>
      <div className="card space-y-4 p-4 sm:p-6">
        <Bone className="h-5 w-48" />
        <Bone className="h-10 w-40 rounded-lg" />
        <Bone className="h-10 w-56 rounded-lg" />
      </div>
    </StaffLoadingShell>
  )
}
