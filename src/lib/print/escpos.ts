const ESC = 0x1b
const GS = 0x1d

/**
 * A 1-bit image (toMonochrome's layout) → the ESC/POS bytes that print it: ESC @ (initialise), then the image in
 * stripes of `stripe` rows, each as GS v 0 (raster bit image, normal density: 1d 76 30 00 xL xH yL yH d1…dk, x =
 * bytes per row, y = rows in the stripe, little-endian), then ESC d 3 (feed 3 lines) and GS V 1 (partial cut; a
 * printer with no cutter ignores it). Short stripes keep each command small for printers with a little buffer.
 */
export function escposRaster(bits: Uint8Array, widthDots: number, height: number, stripe = 24): Uint8Array {
  const rowBytes = Math.ceil(widthDots / 8)
  if (bits.length !== rowBytes * height) throw new Error('escposRaster: the image does not match the size')
  if (!Number.isInteger(stripe) || stripe < 1 || stripe > 0xffff) throw new Error('escposRaster: bad stripe height')
  const stripes = Math.ceil(height / stripe)
  const out = new Uint8Array(2 + stripes * 8 + bits.length + 6)
  let at = 0
  out.set([ESC, 0x40], at)
  at += 2
  for (let top = 0; top < height; top += stripe) {
    const rows = Math.min(stripe, height - top)
    out.set([GS, 0x76, 0x30, 0x00, rowBytes & 0xff, rowBytes >> 8, rows & 0xff, rows >> 8], at)
    at += 8
    out.set(bits.subarray(top * rowBytes, (top + rows) * rowBytes), at)
    at += rows * rowBytes
  }
  out.set([ESC, 0x64, 0x03, GS, 0x56, 0x01], at)
  return out
}
