import { Bone, LoadingShell } from '@/components/skeleton'

// Shown instantly after a QR scan while the menu loads.
export default function MenuLoading() {
  return (
    <LoadingShell className="mx-auto max-w-lg">
      <div className="border-b border-line bg-white px-4 py-4">
        <Bone className="h-6 w-44" />
        <Bone className="mt-2 h-5 w-20" />
      </div>
      <div className="flex gap-6 border-b border-line bg-white px-4 py-3">
        <Bone className="h-4 w-14" />
        <Bone className="h-4 w-14" />
        <Bone className="h-4 w-14" />
      </div>
      <div className="space-y-3 px-4 py-5">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="card flex gap-3 p-3">
            <div className="flex-1 space-y-2">
              <Bone className="h-5 w-40" />
              <Bone className="h-4 w-56" />
              <Bone className="h-5 w-16" />
            </div>
            <Bone className="h-22 w-22 rounded-lg" />
          </div>
        ))}
      </div>
    </LoadingShell>
  )
}
