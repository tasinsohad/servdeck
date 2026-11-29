import { describe, expect, it } from 'vitest'
import { toMonochrome } from '@/lib/print/raster'
import { escposRaster } from '@/lib/print/escpos'
import { layoutReceipt, wrapText } from '@/lib/print/layout'

function rgba(width: number, height: number, pixel: (x: number, y: number) => [number, number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set(pixel(x, y), (y * width + x) * 4)
  }
  return data
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ')

describe('toMonochrome', () => {
  it('packs 1 bit per pixel, rows padded to whole bytes, MSB leftmost, 1 = black', () => {
    const image = rgba(10, 2, (_x, y) => (y === 0 ? [0, 0, 0, 255] : [255, 255, 255, 255]))
    const bits = toMonochrome(image, 10, 2)
    expect(bits.length).toBe(4)
    expect(Array.from(bits)).toEqual([0b11111111, 0b11000000, 0, 0])
  })

  it('uses the threshold on luminance and treats transparent pixels as white paper', () => {
    const image = rgba(8, 1, (x) => {
      if (x === 0) return [150, 150, 150, 255] // darker than 160: black
      if (x === 1) return [170, 170, 170, 255] // lighter than 160: white
      if (x === 2) return [0, 0, 0, 0] // transparent black: white
      if (x === 3) return [0, 0, 255, 255] // pure blue is dark: black
      return [255, 255, 255, 255]
    })
    expect(Array.from(toMonochrome(image, 8, 1))).toEqual([0b10010000])
    expect(Array.from(toMonochrome(image, 8, 1, 200))).toEqual([0b11010000])
  })

  it('rejects data that does not match the size', () => {
    expect(() => toMonochrome(new Uint8ClampedArray(12), 2, 2)).toThrow()
  })
})

describe('escposRaster', () => {
  it('initialises, sends GS v 0 stripes of 24 rows, then feeds 3 lines and cuts', () => {
    const bits = new Uint8Array(2 * 30).map((_, i) => i + 1)
    const bytes = escposRaster(bits, 16, 30)
    expect(hex(bytes.slice(0, 2))).toBe('1b 40')
    expect(hex(bytes.slice(2, 10))).toBe('1d 76 30 00 02 00 18 00')
    expect(Array.from(bytes.slice(10, 58))).toEqual(Array.from(bits.slice(0, 48)))
    expect(hex(bytes.slice(58, 66))).toBe('1d 76 30 00 02 00 06 00')
    expect(Array.from(bytes.slice(66, 78))).toEqual(Array.from(bits.slice(48, 60)))
    expect(hex(bytes.slice(78))).toBe('1b 64 03 1d 56 01')
    // 2 init + 2 headers of 8 + 60 image bytes + 6 trailer
    expect(bytes.length).toBe(2 + 16 + 60 + 6)
  })

  it('counts headers and image bytes for any stripe height', () => {
    const bits = new Uint8Array(72 * 100)
    const bytes = escposRaster(bits, 576, 100, 48)
    const headers = []
    for (let i = 0; i < bytes.length - 3; i++) {
      if (bytes[i] === 0x1d && bytes[i + 1] === 0x76 && bytes[i + 2] === 0x30 && bytes[i + 3] === 0x00) headers.push(i)
    }
    expect(headers).toHaveLength(3)
    expect(headers.map((at) => bytes[at + 6])).toEqual([48, 48, 4])
    expect(bytes[headers[0] + 4]).toBe(72)
    expect(bytes[headers[0] + 5]).toBe(0)
    expect(bytes.length).toBe(2 + 3 * 8 + 7200 + 6)
  })

  it('writes widths over 255 bytes per row little-endian', () => {
    const bytes = escposRaster(new Uint8Array(300), 2400, 1)
    expect(hex(bytes.slice(2, 10))).toBe('1d 76 30 00 2c 01 01 00')
  })

  it('rejects bits that do not match the size', () => {
    expect(() => escposRaster(new Uint8Array(5), 16, 3)).toThrow()
  })
})

// A fixed-width "font": every character is 10 units wide at any size.
const measure = (text: string) => Array.from(text).length * 10

describe('wrapText', () => {
  it('breaks at spaces to fit the width', () => {
    expect(wrapText('one two three four', 90, measure)).toEqual(['one two', 'three', 'four'])
  })

  it('breaks a word longer than the width by characters', () => {
    expect(wrapText('abcdefghijkl', 50, measure)).toEqual(['abcde', 'fghij', 'kl'])
  })

  it('keeps Bangla conjuncts whole when breaking a long word', () => {
    // ক্ষ is one grapheme of three code points: it never splits across lines.
    const graphemes = (text: string) => [...new Intl.Segmenter().segment(text)].length * 10
    expect(wrapText('ক্ষক্ষক্ষ', 20, graphemes)).toEqual(['ক্ষক্ষ', 'ক্ষ'])
  })

  it('returns one empty line for empty text', () => {
    expect(wrapText('', 100, measure)).toEqual([''])
  })
})

describe('layoutReceipt', () => {
  it('lays out text, rows, dividers and gaps top to bottom within the width', () => {
    const { height, ops } = layoutReceipt(
      [
        { kind: 'text', text: 'Cafe', align: 'center', bold: true, size: 'large' },
        { kind: 'divider' },
        { kind: 'row', left: '1 × Tea', right: '৳ 20' },
        { kind: 'text', text: '  extra milk' },
        { kind: 'gap' },
      ],
      384,
      (text) => measure(text),
    )
    const texts = ops.filter((op) => op.kind === 'text')
    expect(texts.map((op) => op.text)).toEqual(['Cafe', '1 × Tea', '৳ 20', 'extra milk'])
    // centred, right-aligned, indented
    expect(texts[0].x).toBe((384 - 40) / 2)
    expect(texts[2].x + measure('৳ 20')).toBe(384 - 8)
    expect(texts[3].x).toBe(8 + measure('  '))
    expect(texts[0].font).toMatch(/^bold \d+px sans-serif$/)
    expect(ops.some((op) => op.kind === 'rule')).toBe(true)
    const ys = ops.map((op) => op.y)
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThanOrEqual(ys[i - 1])
    expect(height).toBeGreaterThan(Math.max(...ys))
    expect(Number.isInteger(height)).toBe(true)
  })

  it('wraps a long row label and keeps the amount on its first line', () => {
    const { ops } = layoutReceipt([{ kind: 'row', left: 'aaaa bbbb cccc dddd eeee ffff gggg', right: '৳ 1,000' }], 200, measure)
    const texts = ops.filter((op) => op.kind === 'text')
    const amount = texts.find((op) => op.text === '৳ 1,000')!
    const labels = texts.filter((op) => op.text !== '৳ 1,000')
    expect(labels.length).toBeGreaterThan(1)
    expect(amount.y).toBe(labels[0].y)
    for (const label of labels) expect(label.x + measure(label.text)).toBeLessThanOrEqual(200 - 8 - measure('৳ 1,000'))
  })
})
