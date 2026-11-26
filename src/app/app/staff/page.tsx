import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { CreateStaffForm } from './create-staff-form'
import { StaffRow } from './staff-row'

export default async function StaffPage() {
  const me = await requireStaff(['manager'])
  const supabase = await createClient()
  const { data: team, error } = await supabase
    .from('staff')
    .select('id, name, role, phone, active, must_change_password, is_owner')
    .eq('restaurant_id', me.restaurantId)
    .order('created_at')
  if (error) throw error

  return (
    <section className="max-w-4xl space-y-8">
      <div>
        <h1 className="text-xl font-semibold">Staff accounts</h1>
        <p className="mb-4 mt-1 text-sm text-neutral-600">
          Staff can&apos;t sign up on their own. Create an account here, then give them their mobile number and
          temporary password. They choose their own password at first login.
        </p>
        <CreateStaffForm />
      </div>
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b">
            <th className="py-2 pr-4">Name</th>
            <th className="py-2 pr-4">Login</th>
            <th className="py-2 pr-4">Role</th>
            <th className="py-2 pr-4">Status</th>
            <th className="py-2" />
          </tr>
        </thead>
        <tbody>
          {team.map((member) => (
            <StaffRow key={member.id} member={member} isMe={member.id === me.staffId} />
          ))}
        </tbody>
      </table>
    </section>
  )
}
