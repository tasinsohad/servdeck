import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { CreateStaffForm } from './create-staff-form'
import { StaffRow } from './staff-row'

export default async function StaffPage() {
  const me = await requireStaff(['manager'])
  const supabase = await createClient()
  const [teamResult, push] = await Promise.all([
    supabase
      .from('staff')
      .select('id, name, role, phone, active, must_change_password, is_owner, on_shift')
      .eq('restaurant_id', me.restaurantId)
      .order('created_at'),
    // Managers may read who has push (staff_id), never the endpoints or keys.
    supabase.from('push_subscriptions').select('staff_id').eq('restaurant_id', me.restaurantId),
  ])
  if (teamResult.error) throw teamResult.error
  if (push.error) throw push.error
  const team = teamResult.data
  const devices = new Map<string, number>()
  for (const row of push.data) devices.set(row.staff_id, (devices.get(row.staff_id) ?? 0) + 1)

  return (
    <section className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <div>
        <h1 className="page-title">Staff accounts</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Staff can&apos;t sign up on their own. Create an account here, then give them their mobile number and
          temporary password. They choose their own password at first login.
        </p>
        </div>
        <CreateStaffForm />
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="bg-mist text-xs font-semibold uppercase tracking-wide text-neutral-600">
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Login</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Shift</th>
              <th className="px-4 py-3">Push</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {team.map((member) => (
              <StaffRow
                key={member.id}
                member={member}
                isMe={member.id === me.staffId}
                pushDevices={devices.get(member.id) ?? 0}
              />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
