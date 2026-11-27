import { Bone, LoadingShell } from '@/components/skeleton'

export default function MyTableLoading() {
  return (
    <LoadingShell className="mx-auto max-w-lg">
      <div className="border-b border-line bg-white px-4 py-4">
        <Bone className="h-6 w-44" />
        <Bone className="mt-2 h-5 w-24" />
      </div>
      <div className="space-y-4 px-4 py-5">
        <Bone className="h-6 w-28" />
        {[0, 1].map((i) => (
          <div key={i} className="card space-y-3 p-4">
            <div className="flex justify-between">
              <Bone className="h-5 w-28" />
              <Bone className="h-5 w-20" />
            </div>
            <Bone className="h-4 w-full" />
            <Bone className="h-4 w-3/4" />
            <Bone className="h-5 w-20" />
          </div>
        ))}
      </div>
    </LoadingShell>
  )
}
