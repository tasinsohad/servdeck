import { Bone } from '@/components/skeleton'
import { StaffLoadingShell } from '@/components/staff-loading-shell'

export default function MenuImportLoading() {
  return (
    <StaffLoadingShell className="max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <Bone className="h-3.5 w-24" />
          <Bone className="h-8 w-52" />
          <Bone className="h-4 w-96 max-w-full" />
        </div>
        <Bone className="h-10 w-28 rounded-lg" />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="card space-y-4 p-4 sm:p-6">
          <Bone className="h-5 w-44" />
          <Bone className="h-28 w-full rounded-lg" />
          <Bone className="h-4 w-80 max-w-full" />
          <Bone className="h-11 w-36 rounded-lg" />
        </div>
        <div className="card space-y-3 p-4">
          <Bone className="h-4 w-24" />
          <Bone className="h-2 w-full rounded-full" />
          <Bone className="h-4 w-48" />
        </div>
      </div>
    </StaffLoadingShell>
  )
}
