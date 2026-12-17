'use client'

import { useState } from 'react'
import {
  addGroup,
  addOption,
  addPreset,
  fromPayload,
  groupSummary,
  removeGroup,
  removeOption,
  toPayload,
  updateGroup,
  updateOption,
  type GroupDraft,
} from '@/lib/menu/builder'
import { PlusIcon } from '@/components/icons'
import { useT } from '@/components/staff-text'
import { banglaEnabled } from '@/lib/languages'
import { MAX_CHOICES, MAX_GROUPS, MAX_OPTIONS } from '@/lib/menu/schemas'

const SMALL = 'input !py-1.5'

/**
 * Sizes and extras for the Add dish form: groups and options live in React state and travel in one hidden `groups`
 * field (JSON, checked again on the server). `initial` is the failed save's field, so nothing typed is lost.
 */
export function DishOptionsBuilder({ initial }: { initial?: string }) {
  const t = useT()
  const [groups, setGroups] = useState<GroupDraft[]>(() => fromPayload(initial))
  const full = groups.length >= MAX_GROUPS
  return (
    <div className="space-y-3">
      <input type="hidden" name="groups" value={toPayload(groups)} />
      <p className="text-sm text-muted">{t.menu.builderIntro}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-secondary" disabled={full} onClick={() => setGroups(addPreset(groups, 'sizes'))}>
          {t.menu.addSizes}
        </button>
        <button type="button" className="btn-secondary" disabled={full} onClick={() => setGroups(addPreset(groups, 'extras'))}>
          {t.menu.addExtras}
        </button>
        <button type="button" className="btn-secondary" disabled={full} onClick={() => setGroups(addGroup(groups))}>
          {t.menu.addOptionGroup}
        </button>
      </div>
      {groups.map((group, index) => (
        <GroupCard key={group.id} group={group} n={index + 1} groups={groups} onChange={setGroups} />
      ))}
    </div>
  )
}

type CardProps = { group: GroupDraft; n: number; groups: GroupDraft[]; onChange: (groups: GroupDraft[]) => void }

function GroupCard({ group, n, groups, onChange }: CardProps) {
  const t = useT()
  const bangla = banglaEnabled()
  return (
    <section aria-label={t.menu.optionGroupN(n)} className="space-y-3 rounded-lg border border-line bg-white p-3 shadow-sm sm:p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-600">{t.menu.groupN(n)}</h3>
        <button
          type="button"
          className="btn-danger"
          aria-label={t.menu.removeOptionGroupN(n)}
          onClick={() => onChange(removeGroup(groups, group.id))}
        >
          {t.menu.removeGroup}
        </button>
      </div>
      <div className={`grid gap-2 ${bangla ? 'sm:grid-cols-2' : ''}`}>
        <input
          className={SMALL}
          aria-label={t.menu.groupNameEnN(n)}
          placeholder={t.menu.groupNamePlaceholder}
          maxLength={60}
          value={group.nameEn}
          onChange={(event) => onChange(updateGroup(groups, group.id, { nameEn: event.target.value }))}
        />
        {bangla && (
        <input
          className={SMALL}
          lang="bn"
          aria-label={t.menu.groupNameBnN(n)}
          placeholder={t.menu.groupNameBnPlaceholder}
          maxLength={60}
          value={group.nameBn}
          onChange={(event) => onChange(updateGroup(groups, group.id, { nameBn: event.target.value }))}
        />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select
          className={`${SMALL} !w-auto`}
          aria-label={t.menu.groupRuleN(n)}
          value={group.required ? 'required' : 'optional'}
          onChange={(event) => onChange(updateGroup(groups, group.id, { required: event.target.value === 'required' }))}
        >
          <option value="required">{t.menu.requiredChoose}</option>
          <option value="optional">{t.menu.optionalUpTo}</option>
        </select>
        <input
          className={`${SMALL} !w-20`}
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_CHOICES}
          aria-label={t.menu.groupChoicesN(n)}
          value={group.choices}
          onChange={(event) => onChange(updateGroup(groups, group.id, { choices: event.target.value }))}
        />
      </div>
      <p className="rounded-md bg-mist px-3 py-2 text-sm text-muted">{groupSummary(t, group)}</p>
      <ul className="space-y-2 border-t border-line pt-3">
        {group.options.map((option, optionIndex) => {
          const m = optionIndex + 1
          return (
            <li
              key={option.id}
              className={`grid gap-2 sm:items-center ${bangla ? 'sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6rem_auto]' : 'sm:grid-cols-[minmax(0,1fr)_6rem_auto]'}`}
            >
              <input
                className={SMALL}
                aria-label={t.menu.optionNameEnN(m, n)}
                placeholder={t.menu.optionNamePlaceholder}
                maxLength={60}
                value={option.nameEn}
                onChange={(event) => onChange(updateOption(groups, group.id, option.id, { nameEn: event.target.value }))}
              />
              {bangla && (
              <input
                className={SMALL}
                lang="bn"
                aria-label={t.menu.optionNameBnN(m, n)}
                placeholder={t.menu.optionNameBnPlaceholder}
                maxLength={60}
                value={option.nameBn}
                onChange={(event) => onChange(updateOption(groups, group.id, option.id, { nameBn: event.target.value }))}
              />
              )}
              <input
                className={SMALL}
                inputMode="decimal"
                aria-label={t.menu.optionCostN(m, n)}
                placeholder={t.menu.extraPlaceholder}
                value={option.price}
                onChange={(event) => onChange(updateOption(groups, group.id, option.id, { price: event.target.value }))}
              />
              <button
                type="button"
                className="btn-secondary"
                aria-label={t.menu.removeOptionN(m, n)}
                onClick={() => onChange(removeOption(groups, group.id, option.id))}
              >
                {t.common.remove}
              </button>
            </li>
          )
        })}
      </ul>
      <button
        type="button"
        className="btn-secondary"
        aria-label={t.menu.addOptionToGroupN(n)}
        disabled={group.options.length >= MAX_OPTIONS}
        onClick={() => onChange(addOption(groups, group.id))}
      >
        <PlusIcon />
        {t.menu.addOption}
      </button>
    </section>
  )
}
