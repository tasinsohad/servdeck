import { describe, it, expect } from 'vitest'
import {
  DEFAULT_QR_STYLE,
  MAX_STYLE_BYTES,
  PALETTES,
  PALETTE_IDS,
  QR_STYLE_ERRORS,
  contrastRatio,
  isReadable,
  parseQrStyle,
  qrStyleProblem,
  qrStyleSchema,
  showsPoweredBy,
  type QrStyle,
} from '@/lib/qr/style'

const style = (patch: Partial<QrStyle>): unknown => ({ ...DEFAULT_QR_STYLE, ...patch })

describe('contrast', () => {
  it('uses the WCAG formula', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5)
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2)
  })
  it('needs dark on light at 4:1 or more', () => {
    expect(isReadable('#000000', '#ffffff')).toBe(true)
    expect(isReadable('#6b6b6b', '#ffffff')).toBe(true) // 5.3:1
    expect(isReadable('#8a8a8a', '#ffffff')).toBe(false) // 3.5:1
    expect(isReadable('#ffffff', '#000000')).toBe(false) // light on dark
  })
})

describe('qrStyleSchema', () => {
  it('accepts the default and every ready palette', () => {
    expect(qrStyleSchema.safeParse(DEFAULT_QR_STYLE).success).toBe(true)
    for (const id of PALETTE_IDS) expect(qrStyleProblem(style(PALETTES[id])), id).toBeNull()
  })
  it('refuses a pair below 4:1 with the contrast message', () => {
    expect(qrStyleProblem(style({ dotColor: '#9ca3af' }))).toBe(QR_STYLE_ERRORS.contrast)
    expect(qrStyleProblem(style({ eyeColor: '#fbbf24' }))).toBe(QR_STYLE_ERRORS.contrast)
  })
  it('refuses a dark background', () => {
    expect(qrStyleProblem(style({ background: '#1f2937', dotColor: '#000000' }))).toBe(QR_STYLE_ERRORS.background)
  })
  it('refuses bad colours, long text, unknown keys and wrong types', () => {
    expect(qrStyleProblem(style({ dotColor: 'black' }))).toBe(QR_STYLE_ERRORS.colour)
    expect(qrStyleProblem(style({ dotColor: '#00000' }))).toBe(QR_STYLE_ERRORS.colour)
    expect(qrStyleProblem(style({ headlineMode: 'custom', headlineText: 'x'.repeat(61) }))).toBe(QR_STYLE_ERRORS.headline)
    expect(qrStyleProblem(style({ headlineMode: 'custom', headlineText: '   ' }))).toBe(QR_STYLE_ERRORS.headlineEmpty)
    expect(qrStyleProblem(style({ lines: ['y'.repeat(81)] }))).toBe(QR_STYLE_ERRORS.line)
    expect(qrStyleProblem(style({ lines: ['a', 'b', 'c'] }))).not.toBeNull()
    expect(qrStyleProblem({ ...DEFAULT_QR_STYLE, extra: 1 })).not.toBeNull()
    expect(qrStyleProblem(style({ dots: 'stars' as QrStyle['dots'] }))).not.toBeNull()
    expect(qrStyleProblem(style({ template: 'poster' as QrStyle['template'] }))).not.toBeNull()
    expect(qrStyleProblem(style({ v: 2 as 1 }))).not.toBeNull()
    expect(qrStyleProblem(null)).not.toBeNull()
  })
  it('keeps the largest valid style under the database size limit', () => {
    const largest = style({ headlineMode: 'custom', headlineText: 'ক'.repeat(60), lines: ['খ'.repeat(80), 'গ'.repeat(80)] })
    expect(qrStyleProblem(largest)).toBeNull()
    expect(new TextEncoder().encode(JSON.stringify(largest)).length).toBeLessThanOrEqual(MAX_STYLE_BYTES)
  })
})

describe('parseQrStyle', () => {
  it('falls back to the default for null or anything invalid', () => {
    expect(parseQrStyle(null)).toEqual(DEFAULT_QR_STYLE)
    expect(parseQrStyle({ v: 1 })).toEqual(DEFAULT_QR_STYLE)
    expect(parseQrStyle(style({ dots: 'dots' })).dots).toBe('dots')
  })
})

describe('Powered by Servdeck', () => {
  const hidden = parseQrStyle(style({ hidePoweredBy: true }))
  it('stays on cards of restaurants that may not remove it (Trial, Starter)', () => {
    expect(showsPoweredBy(hidden, false)).toBe(true)
    expect(showsPoweredBy(DEFAULT_QR_STYLE, false)).toBe(true)
  })
  it('can be removed when allowed (Standard, Pro, Custom, or an admin switch)', () => {
    expect(showsPoweredBy(hidden, true)).toBe(false)
    expect(showsPoweredBy(DEFAULT_QR_STYLE, true)).toBe(true)
  })
})
