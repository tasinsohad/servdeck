import { describe, it, expect } from 'vitest'
import { PRINT_DPI, cardFileName, pngSize } from '@/lib/qr/download'

describe('card downloads', () => {
  it('sizes the PNG for print at 300 dpi', () => {
    expect(PRINT_DPI).toBe(300)
    expect(pngSize(90, 140)).toEqual({ width: 1063, height: 1654 })
    expect(pngSize(70, 70)).toEqual({ width: 827, height: 827 })
  })
  it('names files after the label, safely', () => {
    expect(cardFileName('T1')).toBe('qr-T1')
    expect(cardFileName('Roof 2')).toBe('qr-Roof-2')
    expect(cardFileName('../../x')).toBe('qr-x')
    expect(cardFileName('বারান্দা ২')).toBe('qr-বারান্দা-২')
    expect(cardFileName('***')).toBe('qr-card')
  })
})
