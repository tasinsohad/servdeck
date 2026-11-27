import { Bone, LoadingShell } from '@/components/skeleton'

export default function AdminPanelLoading() {
  return (
    <LoadingShell className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <Bone className="h-3.5 w-32" />
          <Bone className="h-8 w-44" />
          <Bone className="h-4 w-72 max-w-full" />
        </div>
        <Bone className="h-9 w-36 rounded-lg" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="card space-y-3 p-5">
            <Bone className="h-3.5 w-24" />
            <Bone className="h-8 w-20" />
          </div>
        ))}
      </div>
      <div className="card space-y-3 p-5">
        <Bone className="h-5 w-40" />
        <Bone className="h-12 w-full" />
        <Bone className="h-12 w-full" />
        <Bone className="h-12 w-full" />
      </div>
    </LoadingShell>
  )
}
