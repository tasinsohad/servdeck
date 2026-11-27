import { formatDhaka, maskPhone } from '@/lib/admin/format'
import type { StaffMember } from '@/lib/admin/schemas'
import { pushStatusLabel } from '@/lib/push/status'

export const ROLE_LABEL: Record<StaffMember['role'], string> = { manager: 'Manager', kitchen: 'Kitchen', waiter: 'Waiter' }

/** The restaurant's staff: masked numbers (enough to recognise on a call), status, last sign-in and push. */
export function StaffTable({ staff }: { staff: StaffMember[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="bg-mist text-left text-xs font-semibold uppercase tracking-wide text-neutral-500">
          <tr>
            <th scope="col" className="px-4 py-3">Name</th>
            <th scope="col" className="px-4 py-3">Role</th>
            <th scope="col" className="px-4 py-3">Mobile</th>
            <th scope="col" className="px-4 py-3">Status</th>
            <th scope="col" className="px-4 py-3">Last sign-in</th>
            <th scope="col" className="px-4 py-3">Push</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {staff.map((member) => (
            <tr key={member.id}>
              <th scope="row" className="px-4 py-3 text-left font-medium text-ink">{member.name}</th>
              <td className="px-4 py-3">
                {ROLE_LABEL[member.role]}
                {member.isOwner && ' · owner'}
              </td>
              <td className="px-4 py-3 tabular-nums">{member.isOwner ? 'Email login' : maskPhone(member.phone)}</td>
              <td className="px-4 py-3">
                <span className={`chip ${member.active ? 'bg-brand-tint text-brand-strong' : 'bg-mist text-neutral-500'}`}>
                  {member.active ? 'Active' : 'Deactivated'}
                </span>
                {member.mustChangePassword && <span className="chip ml-1 bg-amber-50 text-amber-800">Temporary password</span>}
              </td>
              <td className="px-4 py-3 tabular-nums">{formatDhaka(member.lastSignInAt)}</td>
              <td className="px-4 py-3">{pushStatusLabel(member.pushDevices)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
