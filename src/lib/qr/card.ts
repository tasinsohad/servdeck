import { escapeXml, qrLayers, safeImageHref } from './render'
import { contrastRatio, type QrStyle } from './style'
import { banglaEnabled } from '@/lib/languages'

// A whole printable card as one SVG document, in millimetres (one user unit = 1 mm). Pure: the print view (server),
// the designer preview (browser) and the PNG/SVG downloads all draw the same card.

export type CardText = { scanEn: string; scanBn: string; poweredBy: string }
export type CardInput = {
  url: string
  /** A table label ("T4"), or part 3's counter QR label. */
  label: string
  restaurantName: string
  /** The restaurant logo: its public URL on screen, a data: URI in downloads (an SVG image loads nothing else). */
  logoHref: string | null
  /** The default headline and the branding line, from the staff dictionaries (both languages). */
  text: CardText
  /** Accessible names (staff language). */
  a11y: { card: string; qr: string; logo: string }
}
export type RenderedCard = { svg: string; widthMm: number; heightMm: number }

const FONT = "Inter, 'Noto Sans Bengali', system-ui, sans-serif"
/** Average glyph width as a share of the font size: enough to wrap and fit text without measuring it. */
const CHAR = 0.56
const INK = '#111111'
const MUTED = '#444444'
const GAP = 3

type Block = { h: number; draw: (top: number) => string }

const r2 = (value: number) => Math.round(value * 100) / 100

/** Greedy word wrap to at most `max` characters a line; longer words are cut. */
export function wrapText(text: string, max: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    let rest = word
    while (rest.length > max) {
      if (line) lines.push(line)
      lines.push(rest.slice(0, max))
      line = ''
      rest = rest.slice(max)
    }
    if (!line) line = rest
    else if (line.length + 1 + rest.length <= max) line += ` ${rest}`
    else {
      lines.push(line)
      line = rest
    }
  }
  if (line) lines.push(line)
  return lines
}

function textLine(text: string, cx: number, top: number, size: number, width: number, weight: number, fill: string): string {
  const fit = text.length * size * CHAR > width ? ` textLength="${r2(width)}" lengthAdjust="spacingAndGlyphs"` : ''
  return `<text x="${r2(cx)}" y="${r2(top + size * 0.85)}" text-anchor="middle" font-size="${size}" font-weight="${weight}" fill="${fill}"${fit}>${escapeXml(text)}</text>`
}

function textBlock(text: string, cx: number, width: number, size: number, weight: number, fill: string, maxLines = 3): Block | null {
  const lines = wrapText(text, Math.max(4, Math.floor(width / (size * CHAR)))).slice(0, maxLines)
  if (lines.length === 0) return null
  const lineHeight = size * 1.25
  return {
    h: lines.length * lineHeight,
    draw: (top) => lines.map((line, i) => textLine(line, cx, top + i * lineHeight, size, width, weight, fill)).join(''),
  }
}

/** One line that is never wrapped: squeezed to the width when it would overflow (the link). */
function singleLine(text: string, cx: number, width: number, size: number, fill: string): Block {
  return { h: size * 1.25, draw: (top) => textLine(text, cx, top, size, width, 400, fill) }
}

/** The headline lines the style asks for. */
export function headlines(style: QrStyle, text: CardText): string[] {
  if (style.headlineMode === 'none') return []
  if (style.headlineMode === 'custom') return style.headlineText.trim() ? [style.headlineText.trim()] : []
  // Without Bangla on offer (languages.ts) the headline is English whatever was saved.
  if (style.headlineLang === 'en' || !banglaEnabled()) return [text.scanEn]
  if (style.headlineLang === 'bn') return [text.scanBn]
  return [text.scanEn, text.scanBn]
}

function qrBlock(input: CardInput, style: QrStyle, cx: number, side: number): Block {
  const layers = qrLayers(input.url, style, input.logoHref)
  return {
    h: side,
    draw: (top) =>
      `<g role="img" aria-label="${escapeXml(input.a11y.qr)}"><svg x="${r2(cx - side / 2)}" y="${r2(top)}" width="${side}" height="${side}" viewBox="0 0 ${layers.size} ${layers.size}">${layers.body}</svg></g>`,
  }
}

function labelBlock(label: string, cx: number, size: number, maxWidth: number): Block {
  const w = Math.min(maxWidth, Math.max(size * 2.2, label.length * size * CHAR + size * 1.6))
  const h = size * 1.5
  return {
    h,
    draw: (top) =>
      `<rect x="${r2(cx - w / 2)}" y="${r2(top)}" width="${r2(w)}" height="${r2(h)}" rx="${r2(h / 4)}" fill="none" stroke="${INK}" stroke-width="0.4"/>` +
      textLine(label, cx, top + (h - size * 1.05) / 2, size, w - size, 700, INK),
  }
}

function logoBlock(input: CardInput, cx: number, side: number): Block | null {
  const href = safeImageHref(input.logoHref)
  if (!href) return null
  return {
    h: side,
    draw: (top) =>
      `<image role="img" aria-label="${escapeXml(input.a11y.logo)}" href="${escapeXml(href)}" x="${r2(cx - side / 2)}" y="${r2(top)}" width="${side}" height="${side}" preserveAspectRatio="xMidYMid meet"/>`,
  }
}

function stack(blocks: (Block | null)[], top: number, gap = GAP): { h: number; body: string } {
  let y = top
  let body = ''
  for (const block of blocks) {
    if (!block) continue
    body += block.draw(y)
    y += block.h + gap
  }
  return { h: y - top - gap, body }
}

type FaceOptions = { width: number; qr: number; headline: boolean; poweredBy: boolean }

/** Classic, Tent and Banner share this face: logo, name, label, code, headline, own lines, link, branding. */
function face(input: CardInput, style: QrStyle, { width, qr, headline, poweredBy }: FaceOptions): (Block | null)[] {
  const cx = width / 2
  const inner = width - 12
  const heads = headline ? headlines(style, input.text) : []
  return [
    style.showLogo ? logoBlock(input, cx, 14) : null,
    style.showName ? textBlock(input.restaurantName, cx, inner, 5.5, 600, INK, 2) : null,
    style.showLabel ? labelBlock(input.label, cx, 8, inner) : null,
    qrBlock(input, style, cx, qr),
    ...heads.map((line) => textBlock(line, cx, inner, 5, 600, INK, 2)),
    ...style.lines.filter((line) => line.trim()).map((line) => textBlock(line, cx, inner, 3.8, 400, INK, 3)),
    style.showLink ? singleLine(input.url, cx, inner, 2.6, MUTED) : null,
    poweredBy ? textBlock(input.text.poweredBy, cx, inner, 2.6, 400, MUTED, 1) : null,
  ]
}

function documentSvg(input: CardInput, width: number, height: number, body: string): RenderedCard {
  const w = r2(width)
  const h = r2(height)
  return {
    widthMm: w,
    heightMm: h,
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}mm" height="${h}mm" role="group" aria-label="${escapeXml(input.a11y.card)}" font-family="${escapeXml(FONT)}">` +
      body +
      '</svg>',
  }
}

/** White or near-black text on the banner colour, whichever reads better. */
export function bannerInk(accent: string): string {
  return contrastRatio('#ffffff', accent) >= contrastRatio(INK, accent) ? '#ffffff' : INK
}

const PAD = 6

/** Draws one card. `poweredBy` comes from showsPoweredBy(style, removable): the server decides, never the form. */
export function renderCard(input: CardInput, style: QrStyle, poweredBy: boolean): RenderedCard {
  const bg = escapeXml(style.background)
  switch (style.template) {
    case 'classic': {
      const W = 90
      const content = stack(face(input, style, { width: W, qr: 60, headline: true, poweredBy }), PAD)
      const H = content.h + 2 * PAD
      return documentSvg(
        input,
        W,
        H,
        `<rect x="0.2" y="0.2" width="${W - 0.4}" height="${r2(H - 0.4)}" rx="3" fill="${bg}" stroke="#d4d4d4" stroke-width="0.4"/>${content.body}`,
      )
    }
    case 'banner': {
      const W = 90
      const heads = headlines(style, input.text)
      const ink = bannerInk(style.accent)
      const band = stack(heads.map((line) => textBlock(line, W / 2, W - 12, 6, 700, ink, 2)), 5, 1.5)
      const bandH = heads.length ? band.h + 10 : 8
      const content = stack(face(input, style, { width: W, qr: 60, headline: false, poweredBy }), bandH + PAD)
      const H = bandH + content.h + 2 * PAD
      return documentSvg(
        input,
        W,
        H,
        `<rect width="${W}" height="${r2(H)}" fill="${bg}"/><rect width="${W}" height="${r2(bandH)}" fill="${escapeXml(style.accent)}"/>${band.body}${content.body}`,
      )
    }
    case 'tent': {
      // Folds along the dashed line into a standing tent: the top half is the same face turned upside down.
      const W = 100
      const content = stack(face(input, style, { width: W, qr: 56, headline: true, poweredBy }), PAD)
      const half = content.h + 2 * PAD
      return documentSvg(
        input,
        W,
        half * 2,
        `<rect width="${W}" height="${r2(half * 2)}" fill="${bg}" stroke="#d4d4d4" stroke-width="0.4"/>` +
          `<g transform="rotate(180 ${W / 2} ${r2(half / 2)})" aria-hidden="true">${content.body}</g>` +
          `<line x1="0" y1="${r2(half)}" x2="${W}" y2="${r2(half)}" stroke="${escapeXml(style.accent)}" stroke-width="0.4" stroke-dasharray="2 1.5"/>` +
          `<g transform="translate(0 ${r2(half)})">${content.body}</g>`,
      )
    }
    case 'minimal': {
      const W = 70
      const content = stack(
        [
          style.showLabel ? labelBlock(input.label, W / 2, 8, W - 8) : null,
          qrBlock(input, style, W / 2, 58),
          poweredBy ? textBlock(input.text.poweredBy, W / 2, W - 8, 2.4, 400, MUTED, 1) : null,
        ],
        4,
      )
      const H = content.h + 8
      return documentSvg(input, W, H, `<rect width="${W}" height="${r2(H)}" fill="${bg}"/>${content.body}`)
    }
    case 'sticker': {
      // Label, code, first headline line and (when required) the branding line, centred on a 70 mm sticker.
      const D = 70
      const round = style.stickerShape === 'round'
      const head = headlines(style, input.text)[0]
      const blocks = [
        style.showLabel ? labelBlock(input.label, D / 2, round ? 5.5 : 6, round ? 34 : 60) : null,
        qrBlock(input, style, D / 2, round ? 38 : 44),
        head ? textBlock(head, D / 2, round ? 44 : 60, round ? 3.6 : 4, 600, INK, 1) : null,
        poweredBy ? textBlock(input.text.poweredBy, D / 2, round ? 36 : 60, 2.2, 400, MUTED, 1) : null,
      ]
      const measured = stack(blocks, 0, 2)
      const content = stack(blocks, (D - measured.h) / 2, 2)
      const shape = round
        ? `<circle cx="${D / 2}" cy="${D / 2}" r="${D / 2 - 0.2}" fill="${bg}" stroke="#d4d4d4" stroke-width="0.4"/>`
        : `<rect x="0.2" y="0.2" width="${D - 0.4}" height="${D - 0.4}" rx="4" fill="${bg}" stroke="#d4d4d4" stroke-width="0.4"/>`
      return documentSvg(input, D, D, shape + content.body)
    }
  }
}
