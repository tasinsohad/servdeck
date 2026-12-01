import { loadCachedStaffTeam } from '@/lib/app/cached-setup'
import { staffText } from '@/lib/i18n/staff'
import { requireStaff } from '@/lib/auth/staff'
import { PageHeader } from '@/components/page-header'
import { AddStaffAction } from './create-staff-form'
import { StaffRow } from './staff-row'

export default async function StaffPage() {
  const me = await requireStaff(['manager'])
  const t = staffText(me.lang)
  const { team, pushStaffIds, defaultShiftStart, defaultShiftEnd } = await loadCachedStaffTeam(me.restaurantId)
  const devices = new Map<string, number>()
  for (const staffId of pushStaffIds) devices.set(staffId, (devices.get(staffId) ?? 0) + 1)

  return (
    <section className="max-w-5xl space-y-6">
      <PageHeader
        eyebrow={t.staffAdmin.eyebrow}
        title={t.staffAdmin.title}
        description={t.staffAdmin.description}
        actions={<AddStaffAction />}
      />
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm max-sm:block">
          <thead className="max-sm:hidden">
            <tr className="bg-mist text-xs font-semibold uppercase tracking-wide text-neutral-600">
              <th className="px-5 py-3">{t.staffAdmin.colName}</th>
              <th className="px-5 py-3">{t.staffAdmin.colLogin}</th>
              <th className="px-5 py-3">{t.staffAdmin.colRole}</th>
              <th className="px-5 py-3">{t.staffAdmin.colStatus}</th>
              <th className="px-5 py-3">{t.staffAdmin.colShift}</th>
              <th className="px-5 py-3">{t.staffAdmin.colPush}</th>
              <th className="px-5 py-3 text-right" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line max-sm:block">
            {team.map((member) => (
              <StaffRow
                key={member.id}
                member={member}
                isMe={member.id === me.staffId}
                pushDevices={devices.get(member.id) ?? 0}
                defaultShiftStart={defaultShiftStart}
                defaultShiftEnd={defaultShiftEnd}
              />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
