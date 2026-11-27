import { Field } from '@/components/field'
import { can, type AdminRole } from '@/lib/admin/permissions'
import type { RestaurantDetail } from '@/lib/admin/schemas'
import { AdminActionForm } from '../../admin-action-form'
import { changeOwnerEmail, sendOwnerPasswordReset } from './actions'

/** The owner's own login: a reset email (any admin) and, for a lost inbox, a new email (owner admins). */
export function OwnerLogin({ detail: d, role }: { detail: RestaurantDetail; role: AdminRole }) {
  if (!d.owner?.email) return null
  return (
    <section aria-label="Owner login" className="card space-y-4 p-4 shadow-sm sm:p-6">
      <h2 className="text-base font-semibold text-ink">Owner login</h2>
      <AdminActionForm
        label="Send password-reset email"
        action={sendOwnerPasswordReset.bind(null, d.id)}
        description={`Supabase emails ${d.owner.email} a link to choose a new password.`}
      />
      {can(role, 'change_owner_email') && (
        <AdminActionForm
          label="Change owner email"
          action={changeOwnerEmail.bind(null, d.id)}
          confirm={`Change ${d.owner.name}'s login email? The old address stops working at once.`}
          description="For an owner who lost access to their email. A password-reset link goes to the new address."
        >
          <Field label="New owner email" name="email" type="email" autoComplete="off" required />
        </AdminActionForm>
      )}
    </section>
  )
}
