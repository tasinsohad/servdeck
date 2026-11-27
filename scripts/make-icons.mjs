// Draws the Servdeck app icons — a white service bell on a dark square — as public/icon.svg and as
// dependency-free PNGs (public/icon-192.png, public/icon-512.png). The bell stays inside the middle 80%,
// so the 512 px icon also works as a maskable icon. Run: node scripts/make-icons.mjs
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const DARK = [0x17, 0x17, 0x17]
const WHITE = [0xff, 0xff, 0xff]

// The bell in a 100 × 100 box; the SVG and the PNGs use the same numbers.
const DOME = { cx: 50, cy: 58, r: 26 }
const BASE = { x: 18, y: 61, width: 64, height: 6 }
const KNOB = { cx: 50, cy: 28, r: 4.5 }

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect width="100" height="100" fill="#171717"/>
  <path d="M${DOME.cx - DOME.r} ${DOME.cy} A${DOME.r} ${DOME.r} 0 0 1 ${DOME.cx + DOME.r} ${DOME.cy} Z" fill="#ffffff"/>
  <rect x="${BASE.x}" y="${BASE.y}" width="${BASE.width}" height="${BASE.height}" fill="#ffffff"/>
  <circle cx="${KNOB.cx}" cy="${KNOB.cy}" r="${KNOB.r}" fill="#ffffff"/>
</svg>
`

function isBell(x, y) {
  const inDome = y <= DOME.cy && (x - DOME.cx) ** 2 + (y - DOME.cy) ** 2 <= DOME.r ** 2
  const inBase = x >= BASE.x && x <= BASE.x + BASE.width && y >= BASE.y && y <= BASE.y + BASE.height
  const inKnob = (x - KNOB.cx) ** 2 + (y - KNOB.cy) ** 2 <= KNOB.r ** 2
  return inDome || inBase || inKnob
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(bytes) {
  let c = 0xffffffff
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

/** An 8-bit RGB PNG of size × size pixels, sampling the bell at each pixel's centre. */
function png(size) {
  const stride = size * 3 + 1
  const raw = Buffer.alloc(stride * size)
  for (let row = 0; row < size; row++) {
    raw[row * stride] = 0 // filter type: none
    for (let col = 0; col < size; col++) {
      const [r, g, b] = isBell(((col + 0.5) / size) * 100, ((row + 0.5) / size) * 100) ? WHITE : DARK
      const at = row * stride + 1 + col * 3
      raw[at] = r
      raw[at + 1] = g
      raw[at + 2] = b
    }
  }
  const header = Buffer.alloc(13) // compression, filter and interlace stay 0
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // bit depth
  header[9] = 2 // colour type: RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

writeFileSync(join(root, 'public', 'icon.svg'), SVG)
for (const size of [192, 512]) writeFileSync(join(root, 'public', `icon-${size}.png`), png(size))
console.log('make-icons: wrote public/icon.svg, public/icon-192.png, public/icon-512.png')
