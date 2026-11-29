'use client'

import { useActionState } from 'react'
import { resetStaffPassword, setStaffActive, type ResetState } from './actions'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { OverflowMenu, menuItemClass, menuItemDangerClass } from '@/components/overflow-menu'
import { FormMessage } from '@/components/form-message'
import { useT } from '@/components/staff-text'
import type { FormState } from '@/lib/forms'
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

export function StaffRow({ member, isMe, pushDevices }: { member: StaffRowData; isMe: boolean; pushDevices: number }) {
  const t = useT()
  const [state, resetAction, pending] = useActionState<ResetState, FormData>(
    resetStaffPassword.bind(null, member.id),
    {},
  )
  const [activeState, activeAction, toggling] = useActionState<FormState, FormData>(
    setStaffActive.bind(null, member.id, !member.active),
    {},
  )
  const text = t.staffAdmin
  const status = !member.active ? text.deactivated : member.must_change_password ? text.waitingFirstLogin : text.active

  return (
    <tr className="align-top transition-colors hover:bg-mist/60 max-sm:grid max-sm:grid-cols-2 max-sm:items-center max-sm:gap-x-3 max-sm:gap-y-2.5 max-sm:p-4">
      <td className="px-5 py-3.5 font-medium max-sm:col-start-1 max-sm:row-start-1 max-sm:p-0">{member.name}{isMe && text.you}</td>
      <td data-label={text.mobile} className="px-5 py-3.5 tabular-nums max-sm:flex max-sm:items-center max-sm:justify-between max-sm:gap-3 max-sm:p-0 max-sm:col-span-2 max-sm:before:text-xs max-sm:before:font-semibold max-sm:before:uppercase max-sm:before:tracking-wide max-sm:before:text-neutral-500 max-sm:before:content-[attr(data-label)]">{member.phone ? formatBdMobile(member.phone) : text.emailLogin}</td>
      <td className="px-5 py-3.5 max-sm:col-start-2 max-sm:row-start-1 max-sm:justify-self-end max-sm:p-0"><span className="chip bg-mist capitalize text-neutral-700">{t.common.roles[member.role]}{member.is_owner && text.owner}</span></td>
      <td data-label={text.colStatus} className="px-5 py-3.5 max-sm:flex max-sm:items-center max-sm:justify-between max-sm:gap-3 max-sm:p-0 max-sm:col-span-2 max-sm:before:text-xs max-sm:before:font-semibold max-sm:before:uppercase max-sm:before:tracking-wide max-sm:before:text-neutral-500 max-sm:before:content-[attr(data-label)]">
        <span
          className={`chip ${
            !member.active ? 'border border-red-200 bg-red-50 text-red-700' : member.must_change_password ? 'border border-amber-200 bg-amber-50 text-amber-800' : 'bg-brand-tint text-brand-strong'
          }`}
        >
          {status}
        </span>
      </td>
      <td data-label={text.colShift} className="px-5 py-3.5 max-sm:flex max-sm:items-center max-sm:justify-between max-sm:gap-3 max-sm:p-0 max-sm:col-span-2 max-sm:before:text-xs max-sm:before:font-semibold max-sm:before:uppercase max-sm:before:tracking-wide max-sm:before:text-neutral-500 max-sm:before:content-[attr(data-label)]">
        {member.role === 'waiter' ? (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span aria-hidden className={`h-2 w-2 rounded-full ${member.on_shift ? 'bg-brand' : 'bg-neutral-300'}`} />
            {member.on_shift ? text.onShift : text.offShift}
          </span>
        ) : (
          '—'
        )}
      </td>
      <td data-label={text.colPush} className="px-5 py-3.5 max-sm:flex max-sm:items-center max-sm:justify-between max-sm:gap-3 max-sm:p-0 max-sm:col-span-2 max-sm:before:text-xs max-sm:before:font-semibold max-sm:before:uppercase max-sm:before:tracking-wide max-sm:before:text-neutral-500 max-sm:before:content-[attr(data-label)]">
        <span className={`chip ${pushDevices > 0 ? 'bg-brand-tint text-brand-strong' : 'bg-mist text-neutral-600'}`}>
          {pushDevices > 0 ? text.pushOn(pushDevices) : text.pushNotEnabled}
        </span>
      </td>
      <td className="px-5 py-3.5 max-sm:col-span-2 max-sm:p-0">
        {!isMe && !member.is_owner && (
          <div className="flex items-center justify-end gap-2">
            {member.phone && (
              <form action={resetAction}>
                <ConfirmSubmit
                  message={text.resetConfirm(member.name)}
                  disabled={pending}
                  className="btn-secondary min-h-10"
                  aria-label={text.resetPasswordFor(member.name)}
                >
                  {text.resetPassword}
                </ConfirmSubmit>
              </form>
            )}
            <OverflowMenu label={text.moreActionsFor(member.name)}>
              <form action={activeAction}>
                <button
                  disabled={toggling}
                  className={member.active ? menuItemDangerClass : menuItemClass}
                  aria-label={member.active ? text.deactivateName(member.name) : text.reactivateName(member.name)}
                >
                  {member.active ? text.deactivate : text.reactivate}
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
            aria-label={text.newTempPasswordFor(member.name)}
            onFocus={(event) => event.currentTarget.select()}
            className="mt-2 ml-auto block w-44 rounded-lg border border-line bg-mist px-2 py-1.5 font-mono text-sm"
          />
        )}
      </td>
    </tr>
  )
}
