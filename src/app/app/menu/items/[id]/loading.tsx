import { Bone } from '@/components/skeleton'
import { StaffLoadingShell } from '@/components/staff-loading-shell'

export default function DishEditorLoading() {
  return (
    <StaffLoadingShell className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <Bone className="h-3.5 w-24" />
          <Bone className="h-8 w-48" />
          <Bone className="h-4 w-64" />
        </div>
        <Bone className="h-9 w-28 rounded-lg" />
      </div>
      {[0, 1, 2].map((card) => (
        <div key={card} className="card space-y-4 p-4 sm:p-6">
          <Bone className="h-5 w-28" />
          <Bone className="h-10 w-full" />
          <Bone className="h-10 w-full" />
          <Bone className="h-10 w-32 rounded-lg" />
        </div>
      ))}
    </StaffLoadingShell>
  )
}
