import type { ReceiptLine } from './receipt'

/** Where each piece of a receipt goes on the printer's canvas, in printer dots. `y` is the middle of the line. */
export type LayoutOp =
  | { kind: 'text'; text: string; x: number; y: number; font: string }
  | { kind: 'rule'; y: number; x1: number; x2: number }

export type Measure = (text: string, font: string) => number

// Sizes in dots (203 dpi: 8 dots per mm). 24 dots is the printer's own normal font height, so a line holds about as
// many characters as the paper's character count. Bangla has marks above and below the letters: a roomy line height.
const SIZE = { normal: 24, large: 34 } as const
const LINE_HEIGHT = 1.45
const PAD = 8
const ROW_GAP = 12
const DIVIDER = 16
const MARGIN = 4

export const receiptFont = (size: 'normal' | 'large', bold?: boolean) => `${bold ? 'bold ' : ''}${SIZE[size]}px sans-serif`

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter() : null

/** Characters as the reader sees them: a Bangla conjunct or a vowel sign stays with its letter. */
function graphemes(text: string): string[] {
  return segmenter ? Array.from(segmenter.segment(text), (part) => part.segment) : Array.from(text)
}

/** Greedy word wrap to `max`; a word wider than a line breaks between characters. Always at least one line. */
export function wrapText(text: string, max: number, measure: (text: string) => number): string[] {
  const lines: string[] = []
  let current = ''
  for (const word of text.split(' ').filter(Boolean)) {
    const candidate = current ? `${current} ${word}` : word
    if (measure(candidate) <= max) {
      current = candidate
      continue
    }
    if (current) lines.push(current)
    current = ''
    if (measure(word) <= max) {
      current = word
      continue
    }
    for (const char of graphemes(word)) {
      if (current && measure(current + char) > max) {
        lines.push(current)
        current = ''
      }
      current += char
    }
  }
  if (current || lines.length === 0) lines.push(current)
  return lines
}

/** A receipt's lines → text and rules on a canvas `width` dots wide, and the canvas height that holds them. */
export function layoutReceipt(lines: ReceiptLine[], width: number, measure: Measure): { height: number; ops: LayoutOp[] } {
  const inner = width - 2 * PAD
  const ops: LayoutOp[] = []
  let top = MARGIN

  const put = (text: string, x: number, font: string, height: number) => {
    ops.push({ kind: 'text', text, x: Math.round(x), y: Math.round(top + height / 2), font })
  }

  for (const line of lines) {
    switch (line.kind) {
      case 'gap':
        top += Math.round(SIZE.normal * LINE_HEIGHT)
        break
      case 'divider':
        ops.push({ kind: 'rule', y: Math.round(top + DIVIDER / 2), x1: PAD, x2: width - PAD })
        top += DIVIDER
        break
      case 'text': {
        const font = receiptFont(line.size ?? 'normal', line.bold)
        const height = Math.round(SIZE[line.size ?? 'normal'] * LINE_HEIGHT)
        const fit = (text: string) => measure(text, font)
        // Leading spaces indent the line and its continuation lines (option lines under a dish).
        const body = line.text.trimStart()
        const indent = line.align === 'center' || line.align === 'right' ? 0 : fit(line.text.slice(0, line.text.length - body.length))
        for (const part of wrapText(body, inner - indent, fit)) {
          const w = fit(part)
          const x = line.align === 'center' ? PAD + (inner - w) / 2 : line.align === 'right' ? PAD + inner - w : PAD + indent
          put(part, x, font, height)
          top += height
        }
        break
      }
      case 'row': {
        const font = receiptFont('normal', line.bold)
        const height = Math.round(SIZE.normal * LINE_HEIGHT)
        const fit = (text: string) => measure(text, font)
        const rightWidth = fit(line.right)
        const room = inner - rightWidth - ROW_GAP
        if (room < inner * 0.4) {
          // An amount too wide to share the line: the label, then the amount on its own line.
          for (const part of wrapText(line.left, inner, fit)) {
            put(part, PAD, font, height)
            top += height
          }
          put(line.right, PAD + inner - rightWidth, font, height)
          top += height
          break
        }
        wrapText(line.left, room, fit).forEach((part, index) => {
          put(part, PAD, font, height)
          if (index === 0) put(line.right, PAD + inner - rightWidth, font, height)
          top += height
        })
        break
      }
    }
  }
  return { height: Math.ceil(top + MARGIN), ops }
}
