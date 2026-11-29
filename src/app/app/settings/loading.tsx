import { Bone } from '@/components/skeleton'
import { StaffLoadingShell } from '@/components/staff-loading-shell'

export default function SettingsLoading() {
  return (
    <StaffLoadingShell className="max-w-3xl space-y-6">
      <div className="space-y-2">
        <Bone className="h-3.5 w-20" />
        <Bone className="h-8 w-28" />
        <Bone className="h-4 w-64" />
      </div>
      <div className="card space-y-4 p-4 sm:p-6">
        <Bone className="h-5 w-24" />
        <Bone className="h-10 w-full" />
        <Bone className="h-10 w-40" />
        <Bone className="h-16 w-full" />
        <Bone className="h-10 w-32 rounded-lg" />
      </div>
      <div className="card space-y-4 p-4 sm:p-6">
        <Bone className="h-5 w-20" />
        <Bone className="h-24 w-24 rounded-lg" />
        <Bone className="h-10 w-32 rounded-lg" />
      </div>
    </StaffLoadingShell>
  )
}
