import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pickLang } from '@/lib/i18n'
import { banglaEnabled } from '@/lib/languages'
import { staffText } from '@/lib/i18n/staff'
import { staffEn } from '@/lib/i18n/staff/en'
import { headlines } from '@/lib/qr/card'
import { DEFAULT_QR_STYLE } from '@/lib/qr/style'

// The app's default: Bangla not offered anywhere (src/lib/languages.ts). The rest of the suite runs with it on.
describe('without Bangla on offer (the default)', () => {
  beforeEach(() => vi.stubEnv('NEXT_PUBLIC_BANGLA', ''))
  afterEach(() => vi.unstubAllEnvs())

  it('is off unless switched on', () => {
    expect(banglaEnabled()).toBe(false)
  })

  it('shows guests English whatever the cookie or browser says', () => {
    expect(pickLang('bn', 'bn-BD,bn;q=0.9')).toBe('en')
    expect(pickLang(undefined, 'bn-BD,bn;q=0.9')).toBe('en')
  })

  it('gives staff English texts with no mention of Bangla, even for a Bangla choice', () => {
    const t = staffText('bn')
    expect(t.menu.nameInEnglish).toBe('Name')
    expect(t.menu.pageDescription).not.toMatch(/Bangla|[ঀ-৿]/)
    expect(t.import.stepReadText).not.toMatch(/Bangla/)
    expect(t.nav).toEqual(staffEn.nav)
  })

  it('prints the QR headline in English, even on a card saved with both languages', () => {
    const text = { scanEn: 'Scan to order', scanBn: 'অর্ডার করতে স্ক্যান করুন', poweredBy: 'powered by Servdeck' }
    expect(DEFAULT_QR_STYLE.headlineLang).toBe('en')
    expect(headlines({ ...DEFAULT_QR_STYLE, headlineLang: 'both' }, text)).toEqual(['Scan to order'])
    expect(headlines({ ...DEFAULT_QR_STYLE, headlineLang: 'bn' }, text)).toEqual(['Scan to order'])
  })
})

describe('with Bangla on offer', () => {
  beforeEach(() => vi.stubEnv('NEXT_PUBLIC_BANGLA', '1'))
  afterEach(() => vi.unstubAllEnvs())

  it('still defaults to English', () => {
    expect(pickLang(undefined, null)).toBe('en')
    expect(pickLang(undefined, 'en-PH,en;q=0.9')).toBe('en')
  })
})
