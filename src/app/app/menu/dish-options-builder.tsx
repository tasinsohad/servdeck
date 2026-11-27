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
import { MAX_CHOICES, MAX_GROUPS, MAX_OPTIONS } from '@/lib/menu/schemas'

const SMALL = 'input !py-1.5'

/**
 * Sizes and extras for the Add dish form: groups and options live in React state and travel in one hidden `groups`
 * field (JSON, checked again on the server). `initial` is the failed save's field, so nothing typed is lost.
 */
export function DishOptionsBuilder({ initial }: { initial?: string }) {
  const [groups, setGroups] = useState<GroupDraft[]>(() => fromPayload(initial))
  const full = groups.length >= MAX_GROUPS
  return (
    <div className="space-y-3">
      <input type="hidden" name="groups" value={toPayload(groups)} />
      <p className="text-sm text-muted">
        Sizes like Regular and Large, or extras like Extra egg. Customers pick them when they order.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-secondary" disabled={full} onClick={() => setGroups(addPreset(groups, 'sizes'))}>
          Add sizes
        </button>
        <button type="button" className="btn-secondary" disabled={full} onClick={() => setGroups(addPreset(groups, 'extras'))}>
          Add extras
        </button>
        <button type="button" className="btn-secondary" disabled={full} onClick={() => setGroups(addGroup(groups))}>
          Add option group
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
  return (
    <section aria-label={`Option group ${n}`} className="space-y-3 rounded-lg border border-line bg-white p-3 shadow-sm sm:p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-600">Group {n}</h3>
        <button
          type="button"
          className="btn-danger"
          aria-label={`Remove option group ${n}`}
          onClick={() => onChange(removeGroup(groups, group.id))}
        >
          Remove group
        </button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <input
          className={SMALL}
          aria-label={`Option group ${n} name in English`}
          placeholder="Group name, e.g. Size"
          maxLength={60}
          value={group.nameEn}
          onChange={(event) => onChange(updateGroup(groups, group.id, { nameEn: event.target.value }))}
        />
        <input
          className={SMALL}
          lang="bn"
          aria-label={`Option group ${n} name in Bangla (optional)`}
          placeholder="Group name in Bangla (optional)"
          maxLength={60}
          value={group.nameBn}
          onChange={(event) => onChange(updateGroup(groups, group.id, { nameBn: event.target.value }))}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select
          className={`${SMALL} !w-auto`}
          aria-label={`Option group ${n} rule`}
          value={group.required ? 'required' : 'optional'}
          onChange={(event) => onChange(updateGroup(groups, group.id, { required: event.target.value === 'required' }))}
        >
          <option value="required">Required · choose</option>
          <option value="optional">Optional · up to</option>
        </select>
        <input
          className={`${SMALL} !w-20`}
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_CHOICES}
          aria-label={`Option group ${n} number of choices`}
          value={group.choices}
          onChange={(event) => onChange(updateGroup(groups, group.id, { choices: event.target.value }))}
        />
      </div>
      <p className="rounded-md bg-mist px-3 py-2 text-sm text-muted">{groupSummary(group)}</p>
      <ul className="space-y-2 border-t border-line pt-3">
        {group.options.map((option, optionIndex) => {
          const m = optionIndex + 1
          return (
            <li key={option.id} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6rem_auto] sm:items-center">
              <input
                className={SMALL}
                aria-label={`Option ${m} of group ${n} name in English`}
                placeholder="Option name, e.g. Large"
                maxLength={60}
                value={option.nameEn}
                onChange={(event) => onChange(updateOption(groups, group.id, option.id, { nameEn: event.target.value }))}
              />
              <input
                className={SMALL}
                lang="bn"
                aria-label={`Option ${m} of group ${n} name in Bangla (optional)`}
                placeholder="Bangla name (optional)"
                maxLength={60}
                value={option.nameBn}
                onChange={(event) => onChange(updateOption(groups, group.id, option.id, { nameBn: event.target.value }))}
              />
              <input
                className={SMALL}
                inputMode="decimal"
                aria-label={`Option ${m} of group ${n} extra cost (৳)`}
                placeholder="Extra ৳"
                value={option.price}
                onChange={(event) => onChange(updateOption(groups, group.id, option.id, { price: event.target.value }))}
              />
              <button
                type="button"
                className="btn-secondary"
                aria-label={`Remove option ${m} of group ${n}`}
                onClick={() => onChange(removeOption(groups, group.id, option.id))}
              >
                Remove
              </button>
            </li>
          )
        })}
      </ul>
      <button
        type="button"
        className="btn-secondary"
        aria-label={`Add option to group ${n}`}
        disabled={group.options.length >= MAX_OPTIONS}
        onClick={() => onChange(addOption(groups, group.id))}
      >
        <PlusIcon />
        Add option
      </button>
    </section>
  )
}
