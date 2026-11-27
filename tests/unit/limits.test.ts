import { describe, it, expect } from 'vitest'
import { limitMessage, ORDERING_LOCKED_MESSAGE, storageFullMessage } from '@/lib/limits'

describe('limitMessage', () => {
  it.each([
    [
      'limit_tables',
      'Your plan allows 30 active tables. Turn off a table you no longer use, or contact Servdeck support for more.',
    ],
    [
      'limit_staff',
      'Your plan allows 30 active staff accounts. Deactivate someone who has left, or contact Servdeck support for more.',
    ],
    [
      'limit_dishes',
      'Your plan allows 30 dishes. Delete dishes you no longer serve, or contact Servdeck support for more.',
    ],
  ])('words %s with the limit from the error detail', (message, text) => {
    expect(limitMessage({ code: 'P0001', message, details: '30' })).toBe(text)
  })

  it('uses the singular for a limit of one', () => {
    expect(limitMessage({ code: 'P0001', message: 'limit_tables', details: '1' })).toBe(
      'Your plan allows 1 active table. Turn off a table you no longer use, or contact Servdeck support for more.',
    )
  })

  it('still explains a limit when the detail is missing', () => {
    expect(limitMessage({ code: 'P0001', message: 'limit_dishes', details: null })).toBe(
      'Your plan allows only so many dishes. Delete dishes you no longer serve, or contact Servdeck support for more.',
    )
  })

  it('explains the ordering lock', () => {
    expect(limitMessage({ code: 'P0001', message: 'ordering_locked' })).toBe(ORDERING_LOCKED_MESSAGE)
    expect(ORDERING_LOCKED_MESSAGE).toBe(
      'Servdeck support has paused ordering for this restaurant. Contact support to resume it.',
    )
  })

  it('returns null for anything else, so it gets logged', () => {
    expect(limitMessage({ code: '23505', message: 'duplicate key value violates unique constraint' })).toBeNull()
    expect(limitMessage({ message: 'constructor' })).toBeNull()
  })
})

describe('storageFullMessage', () => {
  it('names the quota', () => {
    expect(storageFullMessage(100)).toBe(
      "Your plan's photo storage (100 MB) is full. Remove photos you no longer use, or contact Servdeck support for more.",
    )
  })
})
