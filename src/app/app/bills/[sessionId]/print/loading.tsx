import { Bone } from '@/components/skeleton'
import { StaffLoadingShell } from '@/components/staff-loading-shell'

export default function PrintBillLoading() {
  return (
    <StaffLoadingShell className="space-y-4">
      <Bone className="h-8 w-48" />
      <Bone className="mx-auto h-96 w-72 max-w-full" />
    </StaffLoadingShell>
  )
}
