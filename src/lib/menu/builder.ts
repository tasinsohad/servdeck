import { parseTaka } from '@/lib/money'
import { choiceRule, describeOptions } from '@/lib/menu/summary'
import type { StaffText } from '@/lib/i18n/staff'

/** The Add dish form's sizes-and-extras builder, as plain data so the edits are easy to test. Prices stay as typed text. */
export type OptionDraft = { id: number; nameEn: string; nameBn: string; price: string }
export type GroupDraft = {
  id: number
  nameEn: string
  nameBn: string
  /** Required means the customer must choose `choices`; optional means up to `choices`. */
  required: boolean
  choices: string
  options: OptionDraft[]
}

export type Preset = 'sizes' | 'extras'

// Ids only key React lists; they come from what is already there, never from a clock or random source.
const nextId = (groups: GroupDraft[]) =>
  1 + Math.max(0, ...groups.flatMap((group) => [group.id, ...group.options.map((option) => option.id)]))

const blankOption = (id: number, patch: Partial<OptionDraft> = {}): OptionDraft => ({
  id,
  nameEn: '',
  nameBn: '',
  price: '',
  ...patch,
})

export function addGroup(groups: GroupDraft[]): GroupDraft[] {
  const id = nextId(groups)
  return [...groups, { id, nameEn: '', nameBn: '', required: false, choices: '1', options: [blankOption(id + 1)] }]
}

export function addPreset(groups: GroupDraft[], preset: Preset): GroupDraft[] {
  const id = nextId(groups)
  if (preset === 'sizes') {
    return [
      ...groups,
      {
        id,
        nameEn: 'Size',
        nameBn: '',
        required: true,
        choices: '1',
        options: [blankOption(id + 1, { nameEn: 'Regular', price: '0' }), blankOption(id + 2, { nameEn: 'Large' })],
      },
    ]
  }
  return [
    ...groups,
    { id, nameEn: 'Extras', nameBn: '', required: false, choices: '3', options: [blankOption(id + 1)] },
  ]
}

export const removeGroup = (groups: GroupDraft[], groupId: number): GroupDraft[] =>
  groups.filter((group) => group.id !== groupId)

export const updateGroup = (
  groups: GroupDraft[],
  groupId: number,
  patch: Partial<Omit<GroupDraft, 'id' | 'options'>>,
): GroupDraft[] => groups.map((group) => (group.id === groupId ? { ...group, ...patch } : group))

export function addOption(groups: GroupDraft[], groupId: number): GroupDraft[] {
  const id = nextId(groups)
  return groups.map((group) =>
    group.id === groupId ? { ...group, options: [...group.options, blankOption(id)] } : group,
  )
}

export const removeOption = (groups: GroupDraft[], groupId: number, optionId: number): GroupDraft[] =>
  groups.map((group) =>
    group.id === groupId ? { ...group, options: group.options.filter((option) => option.id !== optionId) } : group,
  )

export const updateOption = (
  groups: GroupDraft[],
  groupId: number,
  optionId: number,
  patch: Partial<Omit<OptionDraft, 'id'>>,
): GroupDraft[] =>
  groups.map((group) =>
    group.id === groupId
      ? { ...group, options: group.options.map((option) => (option.id === optionId ? { ...option, ...patch } : option)) }
      : group,
  )

const isBlankOption = (option: OptionDraft) =>
  option.nameEn.trim() === '' && option.nameBn.trim() === '' && (option.price.trim() === '' || parseTaka(option.price) === 0)

/**
 * The text of the hidden `groups` field (same fields as the dish page's group and option forms).
 * Untouched option rows and groups with nothing in them are left out; a half-filled row is kept so the server can say what is missing.
 */
export function toPayload(groups: GroupDraft[]): string {
  const filled = groups
    .map((group) => ({ ...group, options: group.options.filter((option) => !isBlankOption(option)) }))
    .filter((group) => group.nameEn.trim() !== '' || group.nameBn.trim() !== '' || group.options.length > 0)
  return JSON.stringify(
    filled.map((group) => ({
      nameEn: group.nameEn,
      nameBn: group.nameBn,
      minSelect: group.required ? group.choices : '0',
      maxSelect: group.choices,
      options: group.options.map((option) => ({ nameEn: option.nameEn, nameBn: option.nameBn, priceDelta: option.price })),
    })),
  )
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** The reverse of toPayload, for showing a failed save again. Anything unreadable gives no groups. */
export function fromPayload(raw: string | undefined): GroupDraft[] {
  let json: unknown
  try {
    json = raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
  if (!Array.isArray(json)) return []
  let id = 0
  const groups: GroupDraft[] = []
  for (const item of json) {
    if (!isRecord(item)) continue
    const groupId = ++id
    const options = (Array.isArray(item.options) ? item.options : []).filter(isRecord).map((option) => ({
      id: ++id,
      nameEn: text(option.nameEn),
      nameBn: text(option.nameBn),
      price: text(option.priceDelta),
    }))
    groups.push({
      id: groupId,
      nameEn: text(item.nameEn),
      nameBn: text(item.nameBn),
      required: Number(text(item.minSelect)) > 0,
      choices: text(item.maxSelect) || '1',
      options,
    })
  }
  return groups
}

/** One line under a group: its choice rule and its options, in the words the menu list uses. */
export function groupSummary(t: StaffText, group: GroupDraft): string {
  const max = Number(group.choices)
  const choices = Number.isInteger(max) && max > 0 ? max : 1
  const named = group.options
    .filter((option) => option.nameEn.trim() !== '')
    .map((option) => ({ name_en: option.nameEn.trim(), price_delta: parseTaka(option.price) ?? 0 }))
  const rule = choiceRule(t, group.required ? choices : 0, choices)
  return `${rule} · ${describeOptions(t, named)}`
}
