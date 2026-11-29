import { staffText } from '@/lib/i18n/staff'
import { describe, it, expect } from 'vitest'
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
} from '@/lib/menu/builder'
import { parseGroupsField } from '@/lib/menu/schemas'

const payload = (groups: ReturnType<typeof addGroup>) => JSON.parse(toPayload(groups))

describe('builder presets', () => {
  it('Add sizes pre-fills a required Size group with Regular +0 and Large', () => {
    const [size] = addPreset([], 'sizes')
    expect(size).toMatchObject({ nameEn: 'Size', required: true, choices: '1' })
    expect(size.options.map((o) => [o.nameEn, o.price])).toEqual([
      ['Regular', '0'],
      ['Large', ''],
    ])
  })

  it('Add extras makes an optional Extras group with one empty option', () => {
    const [extras] = addPreset([], 'extras')
    expect(extras).toMatchObject({ nameEn: 'Extras', required: false })
    expect(extras.options).toHaveLength(1)
    expect(extras.options[0]).toMatchObject({ nameEn: '', price: '' })
  })

  it('gives every group and option its own id', () => {
    const groups = addPreset(addPreset(addGroup([]), 'sizes'), 'extras')
    const ids = groups.flatMap((g) => [g.id, ...g.options.map((o) => o.id)])
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('builder edits', () => {
  it('adds, edits and removes groups and options', () => {
    let groups = addGroup([])
    const gid = groups[0].id
    groups = updateGroup(groups, gid, { nameEn: 'Toppings' })
    groups = addOption(groups, gid)
    expect(groups[0].options).toHaveLength(2)
    const oid = groups[0].options[1].id
    groups = updateOption(groups, gid, oid, { nameEn: 'Egg', price: '25' })
    expect(groups[0].options[1]).toMatchObject({ nameEn: 'Egg', price: '25' })
    groups = removeOption(groups, gid, oid)
    expect(groups[0].options).toHaveLength(1)
    groups = removeGroup(groups, gid)
    expect(groups).toEqual([])
  })
})

describe('toPayload / fromPayload', () => {
  it('turns the rule into minimum and maximum', () => {
    let groups = addPreset([], 'sizes')
    groups = updateOption(groups, groups[0].id, groups[0].options[1].id, { price: '80' })
    const extras = addPreset(groups, 'extras')
    const eg = extras[1]
    const withEgg = updateOption(extras, eg.id, eg.options[0].id, { nameEn: 'Extra egg', price: '25' })
    expect(payload(withEgg)).toEqual([
      {
        nameEn: 'Size',
        nameBn: '',
        minSelect: '1',
        maxSelect: '1',
        options: [
          { nameEn: 'Regular', nameBn: '', priceDelta: '0' },
          { nameEn: 'Large', nameBn: '', priceDelta: '80' },
        ],
      },
      {
        nameEn: 'Extras',
        nameBn: '',
        minSelect: '0',
        maxSelect: eg.choices,
        options: [{ nameEn: 'Extra egg', nameBn: '', priceDelta: '25' }],
      },
    ])
    expect(parseGroupsField(toPayload(withEgg)).ok).toBe(true)
  })

  it('leaves out blank options and wholly blank groups', () => {
    expect(payload(addGroup(addGroup([])))).toEqual([])
    // a named group stays, so the server can ask for its options instead of silently dropping it
    expect(payload(addPreset([], 'extras'))[0].options).toEqual([])
  })

  it('keeps a half-filled option so the server can name the problem', () => {
    let groups = addPreset([], 'extras')
    groups = updateOption(groups, groups[0].id, groups[0].options[0].id, { price: '20' })
    expect(payload(groups)[0].options[0]).toMatchObject({ nameEn: '', priceDelta: '20' })
  })

  it('restores a draft from its payload, and survives junk', () => {
    const groups = addPreset([], 'sizes')
    const back = fromPayload(toPayload(groups))
    expect(back[0]).toMatchObject({ nameEn: 'Size', required: true, choices: '1' })
    expect(back[0].options.map((o) => o.nameEn)).toEqual(['Regular', 'Large'])
    expect(fromPayload(undefined)).toEqual([])
    expect(fromPayload('{oops')).toEqual([])
    expect(fromPayload('[1, "x", null]')).toEqual([])
  })
})

describe('groupSummary', () => {
  it('reuses the manager words for the rule and the options', () => {
    let groups = addPreset([], 'sizes')
    groups = updateOption(groups, groups[0].id, groups[0].options[1].id, { price: '80' })
    expect(groupSummary(staffText('en'), groups[0])).toBe('Required · choose 1 · Regular, Large +৳ 80')
  })

  it('says so when an optional group has no options yet', () => {
    expect(groupSummary(staffText('en'), addPreset([], 'extras')[0])).toMatch(/^Optional · up to \d+ · /)
  })
})
