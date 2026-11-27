import { formatDhaka, maskPhone } from '@/lib/admin/format'
import { can, type AdminRole } from '@/lib/admin/permissions'
import type { StaffMember } from '@/lib/admin/schemas'
import { pushStatusLabel } from '@/lib/push/status'
import { AdminActionForm } from '../../admin-action-form'
import { releaseStaffNumber, resetStaffPasswordAsAdmin, setStaffActiveAsAdmin } from './actions'

export const ROLE_LABEL: Record<StaffMember['role'], string> = { manager: 'Manager', kitchen: 'Kitchen', waiter: 'Waiter' }

function StaffActions({ restaurantId, member, role }: { restaurantId: string; member: StaffMember; role: AdminRole }) {
  // The owner signs in with email (Owner login section); accounts without a mobile number have nothing to reset.
  if (member.isOwner || !member.phone) return <span className="text-neutral-500">—</span>
  const masked = maskPhone(member.phone)
  return (
    <details className="group">
      <summary className="cursor-pointer text-sm font-semibold text-brand-strong hover:underline">Manage {member.name}</summary>
      <div className="mt-3 w-72 space-y-4">
        <AdminActionForm
          label={`Reset password: ${member.name}`}
          action={resetStaffPasswordAsAdmin.bind(null, restaurantId, member.id)}
          confirm={`Give ${member.name} a new temporary password? Their current password stops working.`}
        />
        {can(role, 'set_staff_active') &&
          (member.active ? (
            <AdminActionForm
              label={`Deactivate: ${member.name}`}
              tone="danger"
              action={setStaffActiveAsAdmin.bind(null, restaurantId, member.id, false)}
              confirm={`Deactivate ${member.name}? They can no longer log in.`}
            />
          ) : (
            <AdminActionForm
              label={`Reactivate: ${member.name}`}
              tone="action"
              action={setStaffActiveAsAdmin.bind(null, restaurantId, member.id, true)}
            />
          ))}
        {can(role, 'release_number') && !member.active && (
          <AdminActionForm
            label={`Release number: ${member.name}`}
            tone="danger"
            action={releaseStaffNumber.bind(null, restaurantId, member.id)}
            confirm={`Delete ${member.name}'s login so ${masked} can be used again? This cannot be undone.`}
            description="Deletes this login so the number can get a new account (here or at another restaurant)."
          />
        )}
      </div>
    </details>
  )
}

/** The restaurant's staff: masked numbers (enough to recognise on a call), status, last sign-in, push, actions. */
export function StaffTable({ restaurantId, staff, role }: { restaurantId: string; staff: StaffMember[]; role: AdminRole }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[820px] text-sm">
        <thead className="bg-mist text-left text-xs font-semibold uppercase tracking-wide text-neutral-600">
          <tr>
            <th scope="col" className="px-4 py-3">Name</th>
            <th scope="col" className="px-4 py-3">Role</th>
            <th scope="col" className="px-4 py-3">Mobile</th>
            <th scope="col" className="px-4 py-3">Status</th>
            <th scope="col" className="px-4 py-3">Last sign-in</th>
            <th scope="col" className="px-4 py-3">Push</th>
            <th scope="col" className="px-4 py-3">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {staff.map((member) => (
            <tr key={member.id} className="align-top transition-colors hover:bg-mist/60">
              <th scope="row" className="px-4 py-3 text-left font-medium text-ink">{member.name}</th>
              <td className="px-4 py-3">
                {ROLE_LABEL[member.role]}
                {member.isOwner && ' · owner'}
              </td>
              <td className="px-4 py-3 tabular-nums">{member.isOwner ? 'Email login' : maskPhone(member.phone)}</td>
              <td className="px-4 py-3">
                <span className={`chip ${member.active ? 'bg-brand-tint text-brand-strong' : 'bg-mist text-neutral-600'}`}>
                  {member.active ? 'Active' : 'Deactivated'}
                </span>
                {member.mustChangePassword && <span className="chip ml-1 border border-amber-200 bg-amber-50 text-amber-800">Temporary password</span>}
              </td>
              <td className="px-4 py-3 tabular-nums">{formatDhaka(member.lastSignInAt)}</td>
              <td className="px-4 py-3">{pushStatusLabel(member.pushDevices)}</td>
              <td className="px-4 py-3">
                <StaffActions restaurantId={restaurantId} member={member} role={role} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
