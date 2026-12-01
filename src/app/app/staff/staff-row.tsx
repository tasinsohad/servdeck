'use client'

import { useActionState, useState } from 'react'
import {
  resetStaffPassword,
  setStaffActive,
  toggleStaffShift,
  updateStaffShiftSchedule,
  type ResetState,
} from './actions'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { OverflowMenu, menuItemClass, menuItemDangerClass } from '@/components/overflow-menu'
import { FormMessage } from '@/components/form-message'
import { useT } from '@/components/staff-text'
import { formKey, type FormState } from '@/lib/forms'
import { formatBdMobile } from '@/lib/phone'
import type { StaffRole } from '@/lib/auth/staff'
import { computeEffectiveShift, formatShiftRange, toTimeInput } from '@/lib/staff/shift'

export type StaffRowData = {
  id: string
  name: string
  role: StaffRole
  phone: string | null
  active: boolean
  must_change_password: boolean
  is_owner: boolean
  on_shift: boolean
  shift_start: string | null
  shift_end: string | null
  shift_override: string | null
  shift_override_until: string | null
}

export function StaffRow({
  member,
  isMe,
  pushDevices,
  defaultShiftStart,
  defaultShiftEnd,
}: {
  member: StaffRowData
  isMe: boolean
  pushDevices: number
  defaultShiftStart: string | null
  defaultShiftEnd: string | null
}) {
  const t = useT()
  const [editingShift, setEditingShift] = useState(false)
  const [state, resetAction, pending] = useActionState<ResetState, FormData>(
    resetStaffPassword.bind(null, member.id),
    {},
  )
  const [activeState, activeAction, toggling] = useActionState<FormState, FormData>(
    setStaffActive.bind(null, member.id, !member.active),
    {},
  )
  const shiftState = computeEffectiveShift({
    active: member.active,
    role: member.role,
    onShift: member.on_shift,
    shiftStart: member.shift_start,
    shiftEnd: member.shift_end,
    defaultShiftStart,
    defaultShiftEnd,
    shiftOverride: member.shift_override,
    shiftOverrideUntil: member.shift_override_until,
  })
  const [shiftToggleState, shiftToggleAction, togglingShift] = useActionState<FormState, FormData>(
    toggleStaffShift.bind(null, member.id, !shiftState.onShift),
    {},
  )
  const [scheduleState, scheduleAction, savingSchedule] = useActionState<FormState, FormData>(
    updateStaffShiftSchedule.bind(null, member.id),
    {},
  )
  const text = t.staffAdmin
  const status = !member.active ? text.deactivated : member.must_change_password ? text.waitingFirstLogin : text.active
  const range = formatShiftRange(shiftState.effectiveStart, shiftState.effectiveEnd)
  const hasPersonal = Boolean(toTimeInput(member.shift_start) && toTimeInput(member.shift_end))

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
      <td data-label={text.colShift} className="px-5 py-3.5 max-sm:flex max-sm:flex-col max-sm:items-end max-sm:gap-1.5 max-sm:p-0 max-sm:col-span-2 max-sm:before:self-start max-sm:before:text-xs max-sm:before:font-semibold max-sm:before:uppercase max-sm:before:tracking-wide max-sm:before:text-neutral-500 max-sm:before:content-[attr(data-label)]">
        {member.role === 'waiter' ? (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span aria-hidden className={`h-2 w-2 rounded-full ${shiftState.onShift ? 'bg-brand' : 'bg-neutral-300'}`} />
                {shiftState.onShift ? text.onShift : text.offShift}
              </span>
              {member.active && (
                <button
                  type="button"
                  onClick={() => setEditingShift((prev) => !prev)}
                  className="text-xs font-medium text-brand underline-offset-2 hover:underline"
                >
                  {text.editShift}
                </button>
              )}
            </div>
            {(range || shiftState.source === 'override_off' || shiftState.source === 'override_on') && (
              <p className="text-xs text-neutral-500">
                {shiftState.source === 'override_off'
                  ? text.shiftAbsent
                  : shiftState.source === 'override_on'
                    ? text.shiftManualOn
                    : range
                      ? text.shiftAuto(range)
                      : null}
              </p>
            )}
            {editingShift && member.active && (
              <form
                key={formKey(scheduleState, { s: member.shift_start ?? '', e: member.shift_end ?? '' })}
                action={scheduleAction}
                className="flex flex-wrap items-center gap-1.5 pt-1"
              >
                <input
                  type="time"
                  name="shiftStart"
                  aria-label={t.settings.shiftStart}
                  defaultValue={scheduleState.values?.shiftStart ?? toTimeInput(member.shift_start ?? defaultShiftStart)}
                  className="input h-8 px-2 py-1 text-xs"
                />
                <input
                  type="time"
                  name="shiftEnd"
                  aria-label={t.settings.shiftEnd}
                  defaultValue={scheduleState.values?.shiftEnd ?? toTimeInput(member.shift_end ?? defaultShiftEnd)}
                  className="input h-8 px-2 py-1 text-xs"
                />
                <button disabled={savingSchedule} className="btn-action min-h-8 px-2.5 py-1 text-xs">
                  {text.saveShiftTime}
                </button>
                {hasPersonal && (
                  <button
                    type="submit"
                    name="clear"
                    value="1"
                    disabled={savingSchedule}
                    className="btn-secondary min-h-8 px-2 py-1 text-xs"
                  >
                    {text.useRestaurantDefault}
                  </button>
                )}
              </form>
            )}
            <FormMessage state={scheduleState} />
          </div>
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
              {member.role === 'waiter' && member.active && (
                <form action={shiftToggleAction}>
                  <button disabled={togglingShift} className={menuItemClass}>
                    {shiftState.onShift ? text.markAbsent : text.turnShiftOn}
                  </button>
                </form>
              )}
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
          <FormMessage state={shiftToggleState} />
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
