import { describe, it, expect } from 'vitest'
import { isDirection, moveInOrder } from '@/lib/menu/sort'

describe('moveInOrder', () => {
  it('moves an id up', () => {
    expect(moveInOrder(['a', 'b', 'c'], 'c', 'up')).toEqual(['a', 'c', 'b'])
  })

  it('moves an id down', () => {
    expect(moveInOrder(['a', 'b', 'c'], 'a', 'down')).toEqual(['b', 'a', 'c'])
  })

  it.each([
    ['a', 'up'],
    ['c', 'down'],
  ] as const)('returns null when %s is already at the %s end', (id, direction) => {
    expect(moveInOrder(['a', 'b', 'c'], id, direction)).toBeNull()
  })

  it('returns null for an unknown id', () => {
    expect(moveInOrder(['a', 'b'], 'z', 'up')).toBeNull()
  })
})

describe('isDirection', () => {
  it('accepts only up and down', () => {
    expect(isDirection('up')).toBe(true)
    expect(isDirection('down')).toBe(true)
    expect(isDirection('sideways')).toBe(false)
  })
})
