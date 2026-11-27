'use client'

import { useActionState } from 'react'
import { resetStaffPassword, setStaffActive, type ResetState } from './actions'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { OverflowMenu, menuItemClass, menuItemDangerClass } from '@/components/overflow-menu'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import { pushStatusLabel } from '@/lib/push/status'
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
  on_shift: boolean
}

function statusOf(member: StaffRowData): string {
  if (!member.active) return 'Deactivated'
  if (member.must_change_password) return 'Waiting for first login'
  return 'Active'
}

export function StaffRow({ member, isMe, pushDevices }: { member: StaffRowData; isMe: boolean; pushDevices: number }) {
  const [state, resetAction, pending] = useActionState<ResetState, FormData>(
    resetStaffPassword.bind(null, member.id),
    {},
  )
  const [activeState, activeAction, toggling] = useActionState<FormState, FormData>(
    setStaffActive.bind(null, member.id, !member.active),
    {},
  )
  const toggle = member.active ? 'Deactivate' : 'Reactivate'

  return (
    <tr className="align-top transition-colors hover:bg-mist/60">
      <td className="px-5 py-3.5 font-medium">{member.name}{isMe && ' (you)'}</td>
      <td className="px-5 py-3.5 tabular-nums">{member.phone ? formatBdMobile(member.phone) : 'Email login'}</td>
      <td className="px-5 py-3.5"><span className="chip bg-mist capitalize text-neutral-700">{member.role}{member.is_owner && ' · Owner'}</span></td>
      <td className="px-5 py-3.5">
        <span
          className={`chip ${
            !member.active ? 'border border-red-200 bg-red-50 text-red-700' : member.must_change_password ? 'border border-amber-200 bg-amber-50 text-amber-800' : 'bg-brand-tint text-brand-strong'
          }`}
        >
          {statusOf(member)}
        </span>
      </td>
      <td className="px-5 py-3.5">
        {member.role === 'waiter' ? (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span aria-hidden className={`h-2 w-2 rounded-full ${member.on_shift ? 'bg-brand' : 'bg-neutral-300'}`} />
            {member.on_shift ? 'On shift' : 'Off shift'}
          </span>
        ) : (
          '—'
        )}
      </td>
      <td className="px-5 py-3.5">
        <span className={`chip ${pushDevices > 0 ? 'bg-brand-tint text-brand-strong' : 'bg-mist text-neutral-600'}`}>
          {pushStatusLabel(pushDevices)}
        </span>
      </td>
      <td className="px-5 py-3.5">
        {!isMe && !member.is_owner && (
          <div className="flex items-center justify-end gap-2">
            {member.phone && (
              <form action={resetAction}>
                <ConfirmSubmit
                  message={`Reset ${member.name}'s password? Their current password will stop working.`}
                  disabled={pending}
                  className="btn-secondary min-h-10"
                  aria-label={`Reset password for ${member.name}`}
                >
                  Reset password
                </ConfirmSubmit>
              </form>
            )}
            <OverflowMenu label={`More actions for ${member.name}`}>
              <form action={activeAction}>
                <button
                  disabled={toggling}
                  className={member.active ? menuItemDangerClass : menuItemClass}
                  aria-label={`${toggle} ${member.name}`}
                >
                  {toggle}
                </button>
              </form>
            </OverflowMenu>
          </div>
        )}
        <div className="text-right">
          <FormMessage state={state} />
          <FormMessage state={activeState} />
        </div>
        {state.tempPassword && (
          <input
            readOnly
            value={state.tempPassword}
            aria-label={`New temporary password for ${member.name}`}
            onFocus={(event) => event.currentTarget.select()}
            className="mt-2 ml-auto block w-44 rounded-lg border border-line bg-mist px-2 py-1.5 font-mono text-sm"
          />
        )}
      </td>
    </tr>
  )
}
