import { describe, it, expect } from 'vitest'
import { tableUrl } from '@/lib/site'

describe('tableUrl', () => {
  it('builds a table url and trims trailing slashes', () => {
    expect(tableUrl('abc', 'https://servdeck.app/')).toBe('https://servdeck.app/t/abc')
  })
})
