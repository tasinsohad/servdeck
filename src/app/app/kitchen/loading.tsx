import { StaffLoadingShell } from '@/components/staff-loading-shell'

function DarkBone({ className = '' }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-md bg-slate-800 motion-reduce:animate-none ${className}`} />
}

export default function KitchenLoading() {
  return (
    <StaffLoadingShell className="space-y-6 rounded-xl bg-[#0B1220] p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1F2937] pb-4">
        <DarkBone className="h-8 w-36" />
        <div className="flex gap-3">
          <DarkBone className="h-10 w-32 rounded-xl" />
          <DarkBone className="h-10 w-36 rounded-xl" />
        </div>
      </div>
      <div className="grid items-start gap-6 md:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((col) => (
          <div key={col} className="space-y-3">
            <DarkBone className="h-7 w-32" />
            <div className="space-y-4 rounded-xl border border-[#1F2937] bg-[#111827] p-5">
              <DarkBone className="h-8 w-40" />
              <DarkBone className="h-5 w-full" />
              <DarkBone className="h-5 w-3/4" />
              <DarkBone className="h-14 w-full rounded-xl" />
            </div>
          </div>
        ))}
      </div>
    </StaffLoadingShell>
  )
}
