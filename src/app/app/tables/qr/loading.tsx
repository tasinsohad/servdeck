import { Bone } from '@/components/skeleton'
import { StaffLoadingShell } from '@/components/staff-loading-shell'

export default function QrDesignLoading() {
  return (
    <StaffLoadingShell className="max-w-6xl space-y-6">
      <div className="space-y-2">
        <Bone className="h-3.5 w-24" />
        <Bone className="h-8 w-36" />
        <Bone className="h-4 w-80" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="card space-y-4 p-5">
          {[0, 1, 2, 3, 4].map((row) => (
            <Bone key={row} className="h-16 w-full rounded-lg" />
          ))}
        </div>
        <Bone className="h-[30rem] w-full rounded-lg" />
      </div>
    </StaffLoadingShell>
  )
}
