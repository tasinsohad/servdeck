import { AlertIcon } from '@/components/icons'
import { Checkbox, Field, Select } from '@/components/field'
import { PLAN_LABEL } from '@/lib/admin/format'
import { can, type AdminRole } from '@/lib/admin/permissions'
import { PLANS, type RestaurantDetail } from '@/lib/admin/schemas'
import { AdminActionForm } from '../../admin-action-form'
import {
  deleteRestaurant,
  setRestaurantFeatures,
  setRestaurantLimits,
  setRestaurantStatus,
  signOutRestaurant,
  updateRestaurantProfile,
} from './actions'

const CARD = 'card space-y-4 p-4 shadow-sm sm:p-6'
const H2 = 'text-base font-semibold text-ink'

/** Owner-admin controls for one restaurant. Support admins get a note instead (the server refuses them anyway). */
export function AccountActions({ detail: d, role }: { detail: RestaurantDetail; role: AdminRole }) {
  if (!can(role, 'change_status')) {
    return (
      <section aria-label="Account controls" className={CARD}>
        <h2 className={H2}>Account controls</h2>
        <p className="text-sm text-muted">
          Only owner admins can suspend, close, delete, edit or change limits. You can send password resets, reset staff
          passwords and add notes.
        </p>
      </section>
    )
  }
  const closeForm = (
    <AdminActionForm
      label="Close account"
      tone="danger"
      action={setRestaurantStatus.bind(null, d.id, 'closed')}
      confirm={`Close ${d.name}'s account? Its data is kept and an owner admin can reopen it.`}
      description="A permanent stop. The data is kept for records; the account can be reopened."
    />
  )
  return (
    <>
      <section aria-label="Status" className={CARD}>
        <h2 className={H2}>Status</h2>
        {d.status === 'active' && (
          <p className="text-sm text-muted">This restaurant is active. Suspending or closing it is under Danger zone below.</p>
        )}
        {d.status === 'suspended' && (
          <AdminActionForm label="Reactivate restaurant" tone="action" action={setRestaurantStatus.bind(null, d.id, 'active')} />
        )}
        {d.status === 'closed' && (
          <AdminActionForm label="Reopen account" tone="action" action={setRestaurantStatus.bind(null, d.id, 'active')} />
        )}
      </section>

      <section aria-label="Plan and limits" className={CARD}>
        <h2 className={H2}>Plan and limits</h2>
        <AdminActionForm label="Save plan and limits" tone="primary" action={setRestaurantLimits.bind(null, d.id)}>
          <Select label="Plan" name="plan" defaultValue={d.plan} options={PLANS.map((p) => ({ value: p, label: PLAN_LABEL[p] }))} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Max tables" name="maxTables" type="number" min={1} max={1000} defaultValue={d.limits.maxTables} required />
            <Field label="Max staff" name="maxStaff" type="number" min={1} max={500} defaultValue={d.limits.maxStaff} required />
            <Field label="Max dishes" name="maxDishes" type="number" min={1} max={5000} defaultValue={d.limits.maxDishes} required />
            <Field label="Storage (MB)" name="storageMb" type="number" min={1} max={100000} defaultValue={d.limits.storageMb} required />
            <Field
              label="AI imports per month"
              name="aiImportsPerMonth"
              type="number"
              min={0}
              max={1000}
              defaultValue={d.limits.aiImportsPerMonth}
              required
            />
          </div>
        </AdminActionForm>
      </section>

      <section aria-label="Feature switches" className={CARD}>
        <h2 className={H2}>Feature switches</h2>
        <AdminActionForm
          label="Save feature switches"
          tone="primary"
          action={setRestaurantFeatures.bind(null, d.id)}
          confirmChange={[
            { name: 'orderingLocked', to: true, message: `Pause ordering at ${d.name}? Its manager can't resume it until you unlock it.` },
          ]}
        >
          <Checkbox label="AI menu import" name="aiImportEnabled" defaultChecked={d.settings.aiImportEnabled} />
          <Checkbox label="Pause ordering (the manager can't resume it)" name="orderingLocked" defaultChecked={d.settings.orderingLocked} />
        </AdminActionForm>
      </section>

      <section aria-label="Edit profile" className={CARD}>
        <h2 className={H2}>Edit profile</h2>
        <AdminActionForm label="Save profile" tone="primary" action={updateRestaurantProfile.bind(null, d.id)}>
          <Field label="Restaurant name" name="name" defaultValue={d.name} maxLength={120} required />
          <Field label="Web address" name="slug" defaultValue={d.slug} maxLength={60} required />
          <Field label="Owner name" name="ownerName" defaultValue={d.owner?.name ?? ''} maxLength={80} required />
        </AdminActionForm>
      </section>

      <section aria-label="Danger zone" className="card space-y-5 border-red-300 bg-white p-4 sm:p-6">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-red-700">
            <AlertIcon className="h-4 w-4" />
            Danger zone
          </h2>
          <p className="mt-0.5 text-sm text-muted">These lock staff out or remove data. Each one asks for a reason.</p>
        </div>
        {d.status === 'active' && (
          <AdminActionForm
            label="Suspend restaurant"
            tone="danger"
            action={setRestaurantStatus.bind(null, d.id, 'suspended')}
            confirm={`Suspend ${d.name}? Its staff are locked out and customers can't order until you reactivate it.`}
            description="Staff can't log in or act, customers see “temporarily unavailable”, and no notifications are sent."
          />
        )}
        {d.status !== 'closed' && closeForm}
        {d.status === 'closed' && (
          <AdminActionForm
            label="Delete permanently"
            tone="danger"
            action={deleteRestaurant.bind(null, d.id)}
            confirm={`Delete ${d.name} and everything in it? This cannot be undone.`}
            description="Deletes the restaurant, its menu, tables, orders, staff logins and photos. The audit log keeps a record."
          >
            <Field label="Type the restaurant name to confirm" name="confirmName" autoComplete="off" required />
          </AdminActionForm>
        )}
        <AdminActionForm
          label="Sign out all users"
          tone="danger"
          action={signOutRestaurant.bind(null, d.id)}
          confirm={`Sign out everyone at ${d.name}? They will have to log in again.`}
          description="Ends every staff and owner session, for example after a shared or stolen password."
        />
      </section>
    </>
  )
}
