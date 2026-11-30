import QRCode from 'qrcode'
import type { DotStyle, EyeStyle, QrStyle } from './style'

// Draws a QR code as SVG from the qrcode package's module matrix. Pure (no DOM, no Node APIs): the print view
// renders it on the server, the designer's live preview in the browser. One SVG user unit = one module.

/** Light modules around the code, in modules. */
export const QUIET_ZONE = 2
/** The logo square's side as a share of the code's side (≈ 12 % of the area; never more than 20 %). */
export const LOGO_SIDE = 0.34
export const LOGO_MAX_SHARE = 0.2

type Box = { start: number; size: number }
export type QrLayers = { size: number; body: string; modules: number; logo: Box | null; level: 'M' | 'H' }

const r3 = (value: number) => Math.round(value * 1000) / 1000

/** The centred square left empty for the logo: `size` modules a side, starting at module `start`. */
export function logoBox(modules: number): Box {
  let size = Math.floor(modules * LOGO_SIDE)
  if (size % 2 !== modules % 2) size -= 1 // same parity as the code, so the box sits exactly in the middle
  return { start: (modules - size) / 2, size }
}

/** Escapes text for SVG/XML content and attribute values. */
export function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Only web and inline image links reach an SVG href. */
export function safeImageHref(href: string | null): string | null {
  if (!href) return null
  return /^https?:\/\//i.test(href) || /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(href) ? href : null
}

function inEye(row: number, col: number, n: number): boolean {
  return (row < 7 && col < 7) || (row < 7 && col >= n - 7) || (row >= n - 7 && col < 7)
}

// Every subpath is drawn clockwise, so overlapping shapes (joined dots) add up under the nonzero fill rule.
function dotPath(x: number, y: number, style: DotStyle, dark: (dRow: number, dCol: number) => boolean): string {
  switch (style) {
    case 'square':
      return `M${x},${y}h1v1h-1z`
    case 'rounded':
      return roundedSquare(x, y, 1, 0.3)
    case 'dots':
      return `M${r3(x + 0.05)},${r3(y + 0.5)}a.45,.45 0 1 1 .9,0a.45,.45 0 1 1 -.9,0z`
    case 'joined': {
      let d = `M${x},${r3(y + 0.5)}a.5,.5 0 1 1 1,0a.5,.5 0 1 1 -1,0z`
      if (dark(0, 1)) d += `M${r3(x + 0.5)},${y}h1v1h-1z`
      if (dark(1, 0)) d += `M${x},${r3(y + 0.5)}h1v1h-1z`
      return d
    }
  }
}

function roundedSquare(x: number, y: number, side: number, r: number, counterClockwise = false): string {
  const e = r3(side - 2 * r)
  if (!counterClockwise) {
    return `M${r3(x + r)},${y}h${e}a${r},${r} 0 0 1 ${r},${r}v${e}a${r},${r} 0 0 1 -${r},${r}h-${e}a${r},${r} 0 0 1 -${r},-${r}v-${e}a${r},${r} 0 0 1 ${r},-${r}z`
  }
  return `M${r3(x + r)},${y}a${r},${r} 0 0 0 -${r},${r}v${e}a${r},${r} 0 0 0 ${r},${r}h${e}a${r},${r} 0 0 0 ${r},-${r}v-${e}a${r},${r} 0 0 0 -${r},-${r}z`
}

/** A corner eye: a 7×7 ring (drawn with its hole, evenodd) and a 3×3 pupil. */
function eyePaths(x: number, y: number, style: EyeStyle): { ring: string; pupil: string } {
  switch (style) {
    case 'square':
      return { ring: `M${x},${y}h7v7h-7zM${x + 1},${y + 1}v5h5v-5z`, pupil: `M${x + 2},${y + 2}h3v3h-3z` }
    case 'rounded':
      return { ring: roundedSquare(x, y, 7, 2) + roundedSquare(x + 1, y + 1, 5, 1.5, true), pupil: roundedSquare(x + 2, y + 2, 3, 1) }
    case 'round':
      return {
        ring: `M${x},${y + 3.5}a3.5,3.5 0 1 1 7,0a3.5,3.5 0 1 1 -7,0zM${x + 1},${y + 3.5}a2.5,2.5 0 1 0 5,0a2.5,2.5 0 1 0 -5,0z`,
        pupil: `M${x + 2},${y + 3.5}a1.5,1.5 0 1 1 3,0a1.5,1.5 0 1 1 -3,0z`,
      }
  }
}

type CodeStyle = Pick<QrStyle, 'dots' | 'eyes' | 'dotColor' | 'eyeColor' | 'background' | 'codeLogo'>

/**
 * The code's drawing without the outer <svg>, so a card can place it. With a logo (style.codeLogo and an href) the
 * error correction rises to H and the modules under the logo are left out (at most LOGO_MAX_SHARE of the code).
 * Function patterns (timing, alignment, format) are always drawn as squares: decoders look for their exact shape.
 */
export function qrLayers(url: string, style: CodeStyle, logoHref: string | null = null): QrLayers {
  const href = style.codeLogo ? safeImageHref(logoHref) : null
  const level = href ? 'H' : 'M'
  const matrix = QRCode.create(url, { errorCorrectionLevel: level }).modules
  const n = matrix.size
  const box = href ? logoBox(n) : null
  const covered = (row: number, col: number) =>
    box !== null && row >= box.start && row < box.start + box.size && col >= box.start && col < box.start + box.size
  const isDark = (row: number, col: number) =>
    row >= 0 && col >= 0 && row < n && col < n && matrix.get(row, col) === 1 && !inEye(row, col, n) && !covered(row, col)

  let dots = ''
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (!isDark(row, col)) continue
      const shape = matrix.isReserved(row, col) ? 'square' : style.dots
      dots += dotPath(col + QUIET_ZONE, row + QUIET_ZONE, shape, (dRow, dCol) => isDark(row + dRow, col + dCol))
    }
  }
  let ring = ''
  let pupil = ''
  for (const [row, col] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    const eye = eyePaths(col + QUIET_ZONE, row + QUIET_ZONE, style.eyes)
    ring += eye.ring
    pupil += eye.pupil
  }

  const size = n + 2 * QUIET_ZONE
  let body =
    `<rect width="${size}" height="${size}" fill="${escapeXml(style.background)}"/>` +
    `<path fill="${escapeXml(style.dotColor)}" d="${dots}"/>` +
    `<path fill="${escapeXml(style.eyeColor)}" fill-rule="evenodd" d="${ring}"/>` +
    `<path fill="${escapeXml(style.eyeColor)}" d="${pupil}"/>`
  if (box && href) {
    const at = box.start + QUIET_ZONE + 0.5
    const side = box.size - 1
    body += `<image href="${escapeXml(href)}" x="${at}" y="${at}" width="${side}" height="${side}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"/>`
  }
  return { size, body, modules: n, logo: box, level }
}

/** The QR code alone as an SVG document (scales to its container: viewBox only). */
export function renderQr(url: string, style: CodeStyle, logoHref: string | null = null): string {
  const { size, body } = qrLayers(url, style, logoHref)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">${body}</svg>`
}
