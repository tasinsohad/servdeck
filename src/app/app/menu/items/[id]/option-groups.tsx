'use client'

import { useActionState } from 'react'
import { addOption, addOptionGroup, deleteOption, deleteOptionGroup, updateOption, updateOptionGroup } from './actions'
import { Field } from '@/components/field'
import { useT } from '@/components/staff-text'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import { formKey, type FormState } from '@/lib/forms'
import { takaAmount } from '@/lib/money'
import type { StaffText } from '@/lib/i18n/staff'
import { MAX_CHOICES } from '@/lib/menu/schemas'

export type OptionData = { id: string; name_en: string; name_bn: string; price_delta: number }
export type GroupData = {
  id: string
  name_en: string
  name_bn: string
  min_select: number
  max_select: number
  options: OptionData[]
}

function ruleText(t: StaffText, min: number, max: number): string {
  if (min === 0) return t.menu.ruleChooseUpTo(max)
  return min === max ? t.menu.ruleRequired(min) : t.menu.ruleRequiredRange(min, max)
}

const SMALL = 'input !py-1.5'

type GroupValues = { nameEn: string; nameBn: string; minSelect: string; maxSelect: string }

function GroupFields({ values }: { values: GroupValues }) {
  const t = useT()
  return (
    <>
      <Field label={t.menu.groupNameEn} name="nameEn" defaultValue={values.nameEn} required className={SMALL} />
      <Field label={t.menu.groupNameBn} name="nameBn" lang="bn" defaultValue={values.nameBn} className={SMALL} />
      <Field
        label={t.menu.minChoices}
        name="minSelect"
        type="number"
        inputMode="numeric"
        min={0}
        max={MAX_CHOICES}
        defaultValue={values.minSelect}
        className={SMALL}
      />
      <Field
        label={t.menu.maxChoices}
        name="maxSelect"
        type="number"
        inputMode="numeric"
        min={1}
        max={MAX_CHOICES}
        defaultValue={values.maxSelect}
        className={SMALL}
      />
    </>
  )
}

type OptionValues = { nameEn: string; nameBn: string; priceDelta: string }

function OptionFields({ values }: { values: OptionValues }) {
  const t = useT()
  return (
    <>
      <Field label={t.menu.optionNameEn} name="nameEn" defaultValue={values.nameEn} required className={SMALL} />
      <Field label={t.menu.optionNameBn} name="nameBn" lang="bn" defaultValue={values.nameBn} className={SMALL} />
      <Field label={t.menu.extraPrice} name="priceDelta" inputMode="decimal" defaultValue={values.priceDelta} className={SMALL} />
    </>
  )
}

export function AddGroupForm({ dishId }: { dishId: string }) {
  const t = useT()
  const [state, formAction, pending] = useActionState<FormState, FormData>(addOptionGroup.bind(null, dishId), {})
  const v = state.values
  return (
    <form
      key={formKey(state)}
      action={formAction}
      aria-label={t.menu.addOptionGroup}
      className="grid gap-3 rounded-lg border border-dashed border-neutral-300 bg-mist/50 p-4 sm:grid-cols-4 sm:items-end"
    >
      <h3 className="font-semibold sm:col-span-4">{t.menu.addOptionGroup}</h3>
      <GroupFields
        values={{ nameEn: v?.nameEn ?? '', nameBn: v?.nameBn ?? '', minSelect: v?.minSelect ?? '0', maxSelect: v?.maxSelect ?? '1' }}
      />
      <p className="text-sm text-muted sm:col-span-4">{t.menu.addGroupHelp}</p>
      <div className="sm:col-span-4">
        <FormMessage state={state} />
      </div>
      <button disabled={pending} className="btn-action justify-self-start">{t.menu.addOptionGroup}</button>
    </form>
  )
}

export function GroupEditor({ dishId, group }: { dishId: string; group: GroupData }) {
  const t = useT()
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    updateOptionGroup.bind(null, dishId, group.id),
    {},
  )
  const v = state.values
  const initial = {
    nameEn: group.name_en,
    nameBn: group.name_bn,
    minSelect: String(group.min_select),
    maxSelect: String(group.max_select),
  }
  const missing = group.min_select - group.options.length

  return (
    <section aria-label={t.menu.optionGroupNamed(group.name_en)} className="space-y-3 rounded-lg border border-line bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-baseline gap-3">
        <h3 className="font-semibold">{group.name_en}</h3>
        <span className="chip bg-mist text-neutral-600">{ruleText(t, group.min_select, group.max_select)}</span>
      </div>
      <form key={formKey(state, initial)} action={formAction} className="grid gap-3 sm:grid-cols-5 sm:items-end">
        <GroupFields
          values={{
            nameEn: v?.nameEn ?? initial.nameEn,
            nameBn: v?.nameBn ?? initial.nameBn,
            minSelect: v?.minSelect ?? initial.minSelect,
            maxSelect: v?.maxSelect ?? initial.maxSelect,
          }}
        />
        <button disabled={pending} className="btn-secondary">{t.menu.saveGroup}</button>
      </form>
      <FormMessage state={state} />
      {missing > 0 && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {t.menu.groupShort(group.min_select)}
        </p>
      )}
      <ul className="space-y-2">
        {group.options.map((option) => (
          <li key={option.id}>
            <OptionRow dishId={dishId} option={option} />
          </li>
        ))}
      </ul>
      <AddOptionForm dishId={dishId} groupId={group.id} />
      <DeleteGroupForm dishId={dishId} group={group} />
    </section>
  )
}

function OptionRow({ dishId, option }: { dishId: string; option: OptionData }) {
  const t = useT()
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    updateOption.bind(null, dishId, option.id),
    {},
  )
  const v = state.values
  const initial = { nameEn: option.name_en, nameBn: option.name_bn, priceDelta: takaAmount(option.price_delta) }
  return (
    <div role="group" aria-label={t.menu.optionNamed(option.name_en)} className="rounded-lg bg-mist p-3">
      <form key={formKey(state, initial)} action={formAction} className="grid gap-2 sm:grid-cols-4 sm:items-end">
        <OptionFields
          values={{
            nameEn: v?.nameEn ?? initial.nameEn,
            nameBn: v?.nameBn ?? initial.nameBn,
            priceDelta: v?.priceDelta ?? initial.priceDelta,
          }}
        />
        <button disabled={pending} className="btn-secondary">{t.menu.saveOption}</button>
      </form>
      <FormMessage state={state} />
      <DeleteOptionForm dishId={dishId} optionId={option.id} />
    </div>
  )
}

function AddOptionForm({ dishId, groupId }: { dishId: string; groupId: string }) {
  const t = useT()
  const [state, formAction, pending] = useActionState<FormState, FormData>(addOption.bind(null, dishId, groupId), {})
  const v = state.values
  return (
    <form key={formKey(state)} action={formAction} aria-label={t.menu.addOption} className="grid gap-2 sm:grid-cols-4 sm:items-end">
      <OptionFields values={{ nameEn: v?.nameEn ?? '', nameBn: v?.nameBn ?? '', priceDelta: v?.priceDelta ?? '0' }} />
      <button disabled={pending} className="btn-secondary">{t.menu.addOption}</button>
      <div className="sm:col-span-4">
        <FormMessage state={state} />
      </div>
    </form>
  )
}

function DeleteGroupForm({ dishId, group }: { dishId: string; group: GroupData }) {
  const t = useT()
  const [state, formAction, pending] = useActionState<FormState, FormData>(deleteOptionGroup.bind(null, dishId, group.id), {})
  return (
    <form action={formAction} className="space-y-2">
      <ConfirmSubmit message={t.menu.deleteGroupConfirm(group.name_en)} className="btn-danger" disabled={pending}>
        {t.menu.deleteGroup}
      </ConfirmSubmit>
      {state.error && <FormMessage state={{ error: state.error }} />}
    </form>
  )
}

function DeleteOptionForm({ dishId, optionId }: { dishId: string; optionId: string }) {
  const t = useT()
  const [state, formAction, pending] = useActionState<FormState, FormData>(deleteOption.bind(null, dishId, optionId), {})
  return (
    <form action={formAction} className="mt-1 space-y-2">
      <button disabled={pending} className="btn-danger">{t.menu.deleteOption}</button>
      {state.error && <FormMessage state={{ error: state.error }} />}
    </form>
  )
}
