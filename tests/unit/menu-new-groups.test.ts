import { describe, it, expect } from 'vitest'
import { MAX_GROUPS, MAX_OPTIONS, parseGroupsField } from '@/lib/menu/schemas'

const size = {
  nameEn: 'Size',
  nameBn: '',
  minSelect: '1',
  maxSelect: '1',
  options: [
    { nameEn: 'Regular', nameBn: '', priceDelta: '0' },
    { nameEn: 'Large', nameBn: 'বড়', priceDelta: '80' },
  ],
}
const parse = (groups: unknown) => parseGroupsField(JSON.stringify(groups))
const errorOf = (groups: unknown) => {
  const r = parse(groups)
  return r.ok ? null : r.error
}

describe('parseGroupsField', () => {
  it('reads valid groups and turns prices into poisha', () => {
    const r = parse([size])
    expect(r.ok && r.groups).toEqual([
      {
        nameEn: 'Size',
        nameBn: '',
        minSelect: 1,
        maxSelect: 1,
        options: [
          { nameEn: 'Regular', nameBn: '', priceDelta: 0 },
          { nameEn: 'Large', nameBn: 'বড়', priceDelta: 8000 },
        ],
      },
    ])
  })

  it('treats a missing or empty field as no groups', () => {
    expect(parseGroupsField('')).toEqual({ ok: true, groups: [] })
    expect(parseGroupsField('[]')).toEqual({ ok: true, groups: [] })
  })

  it('refuses text that is not a list of groups', () => {
    expect(parseGroupsField('{nope').ok).toBe(false)
    expect(parseGroupsField('{"a":1}').ok).toBe(false)
  })

  it('refuses too many groups', () => {
    const many = Array.from({ length: MAX_GROUPS + 1 }, (_, i) => ({ ...size, nameEn: `G${i}` }))
    expect(errorOf(many)).toBe(`Add at most ${MAX_GROUPS} option groups`)
  })

  it('refuses too many options in a group', () => {
    const options = Array.from({ length: MAX_OPTIONS + 1 }, (_, i) => ({ nameEn: `O${i}`, nameBn: '', priceDelta: '0' }))
    expect(errorOf([{ ...size, minSelect: '0', options }])).toBe(`Option group 1: Add at most ${MAX_OPTIONS} options`)
  })

  it('refuses a minimum above the maximum', () => {
    expect(errorOf([{ ...size, minSelect: '3', maxSelect: '2' }])).toBe(
      "Option group 1: Minimum choices can't be more than maximum",
    )
  })

  it('refuses a required group with fewer options than its minimum', () => {
    const r = errorOf([{ ...size, minSelect: '2', maxSelect: '2', options: [size.options[0]] }])
    expect(r).toBe('Option group 1: Add at least 2 options, or make the group optional')
  })

  it('refuses a group with no options', () => {
    expect(errorOf([{ ...size, minSelect: '0', options: [] }])).toBe('Option group 1: Add at least one option')
  })

  it('names the group and option that has a bad price', () => {
    const bad = { ...size, options: [size.options[0], { nameEn: 'Large', nameBn: '', priceDelta: 'abc' }] }
    expect(errorOf([size, bad])).toBe('Option group 2, option 2: Enter an extra price like 0, 20 or 20.50')
  })

  it('refuses a negative price and a blank name', () => {
    expect(errorOf([{ ...size, options: [{ nameEn: 'Large', nameBn: '', priceDelta: '-5' }] }])).toContain('Option group 1, option 1')
    expect(errorOf([{ ...size, nameEn: ' ' }])).toBe('Option group 1: Group name is required')
  })

  it('refuses names over 60 characters', () => {
    expect(errorOf([{ ...size, nameEn: 'x'.repeat(61) }])).toBe('Option group 1: Group name is too long')
  })
})
