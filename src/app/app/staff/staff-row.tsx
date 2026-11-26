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
    <tr className="border-b align-top">
      <td className="py-2 pr-4">{member.name}{isMe && ' (you)'}</td>
      <td className="py-2 pr-4">{member.phone ? formatBdMobile(member.phone) : 'Email login'}</td>
      <td className="py-2 pr-4 capitalize">{member.role}{member.is_owner && ' · Owner'}</td>
      <td className="py-2 pr-4">{statusOf(member)}</td>
      <td className="py-2">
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
              <button className="btn-secondary" aria-label={`${toggle} ${member.name}`}>{toggle}</button>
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
            className="mt-1 w-40 rounded-md border border-neutral-300 bg-neutral-50 px-2 py-1 font-mono text-sm"
          />
        )}
      </td>
    </tr>
  )
}
