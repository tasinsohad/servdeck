import { describe, expect, it } from 'vitest'
import { initialFocusIndex } from '@/lib/menu-focus'

describe('initialFocusIndex', () => {
  it('picks the first enabled non-destructive item', () => {
    expect(initialFocusIndex([{ disabled: false, destructive: false }, { disabled: false, destructive: true }])).toBe(0)
  })
  it('skips disabled items', () => {
    expect(
      initialFocusIndex([
        { disabled: true, destructive: false },
        { disabled: false, destructive: false },
        { disabled: false, destructive: true },
      ]),
    ).toBe(1)
  })
  it('never picks a destructive item', () => {
    expect(initialFocusIndex([{ disabled: false, destructive: true }])).toBeNull()
  })
  it('returns null when every non-destructive item is disabled', () => {
    expect(
      initialFocusIndex([
        { disabled: true, destructive: false },
        { disabled: true, destructive: false },
        { disabled: false, destructive: true },
      ]),
    ).toBeNull()
  })
  it('returns null for an empty menu', () => {
    expect(initialFocusIndex([])).toBeNull()
  })
})
