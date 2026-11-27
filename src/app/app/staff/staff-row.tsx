'use client'

import { useActionState } from 'react'
import { resetStaffPassword, setStaffActive, type ResetState } from './actions'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import { formatBdMobile } from '@/lib/phone'
import type { StaffRole } from '@/lib/auth/staff'

export type StaffRowData = {
  id: string
  name: string
  role: StaffRole
  phone: string | null
  active: boolean
  must_change_password: boolean
  is_owner: boolean
}

function statusOf(member: StaffRowData): string {
  if (!member.active) return 'Deactivated'
  if (member.must_change_password) return 'Waiting for first login'
  return 'Active'
}

export function StaffRow({ member, isMe }: { member: StaffRowData; isMe: boolean }) {
  const [state, resetAction, pending] = useActionState<ResetState, FormData>(
    resetStaffPassword.bind(null, member.id),
    {},
  )
  const toggle = member.active ? 'Deactivate' : 'Reactivate'

  return (
    <tr className="align-top">
      <td className="px-4 py-3 font-medium">{member.name}{isMe && ' (you)'}</td>
      <td className="px-4 py-3 tabular-nums">{member.phone ? formatBdMobile(member.phone) : 'Email login'}</td>
      <td className="px-4 py-3"><span className="chip bg-mist capitalize text-neutral-700">{member.role}{member.is_owner && ' · Owner'}</span></td>
      <td className="px-4 py-3">
        <span
          className={`chip ${
            !member.active ? 'bg-red-50 text-red-700' : member.must_change_password ? 'bg-amber-50 text-amber-800' : 'bg-brand-tint text-brand-strong'
          }`}
        >
          {statusOf(member)}
        </span>
      </td>
      <td className="px-4 py-3">
        {!isMe && !member.is_owner && (
          <div className="flex flex-wrap gap-2">
            {member.phone && (
              <form action={resetAction}>
                <ConfirmSubmit
                  message={`Reset ${member.name}'s password? Their current password will stop working.`}
                  disabled={pending}
                  className="btn-secondary"
                  aria-label={`Reset password for ${member.name}`}
                >
                  Reset password
                </ConfirmSubmit>
              </form>
            )}
            <form action={setStaffActive.bind(null, member.id, !member.active)}>
              <button className={member.active ? 'btn-danger' : 'btn-secondary'} aria-label={`${toggle} ${member.name}`}>{toggle}</button>
            </form>
          </div>
        )}
        <FormMessage state={state} />
        {state.tempPassword && (
          <input
            readOnly
            value={state.tempPassword}
            aria-label={`New temporary password for ${member.name}`}
            onFocus={(event) => event.currentTarget.select()}
            className="mt-2 w-44 rounded-lg border border-line bg-mist px-2 py-1.5 font-mono text-sm"
          />
        )}
      </td>
    </tr>
  )
}
