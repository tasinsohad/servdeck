import { describe, it, expect } from 'vitest'
import { FALLBACK_SETTINGS, parsePublicSettings } from '@/lib/settings'

describe('parsePublicSettings', () => {
  it('reads get_public_settings()', () => {
    expect(parsePublicSettings({ signupsOpen: false, banner: 'Maintenance tonight' })).toEqual({
      signupsOpen: false,
      banner: 'Maintenance tonight',
    })
  })

  it('falls back to open sign-ups and no banner when the answer is unreadable', () => {
    expect(parsePublicSettings(null)).toEqual(FALLBACK_SETTINGS)
    expect(FALLBACK_SETTINGS).toEqual({ signupsOpen: true, banner: null })
  })
})
