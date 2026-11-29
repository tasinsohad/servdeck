/**
 * Canvas pixels (RGBA, as getImageData gives them) → a 1-bit image for a thermal printer: 1 bit per pixel, each row
 * padded to whole bytes, the most significant bit is the leftmost pixel, 1 = black (a printed dot).
 * A pixel prints when its luminance is below the threshold; transparent pixels count as white paper.
 */
export function toMonochrome(rgba: Uint8ClampedArray, width: number, height: number, threshold = 160): Uint8Array {
  if (rgba.length !== width * height * 4) throw new Error('toMonochrome: the pixel data does not match the size')
  const rowBytes = Math.ceil(width / 8)
  const bits = new Uint8Array(rowBytes * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4
      const alpha = rgba[at + 3]
      // ITU-R 601 luminance (integer weights), then laid over white paper by its opacity.
      const luminance = (299 * rgba[at] + 587 * rgba[at + 1] + 114 * rgba[at + 2]) / 1000
      const onPaper = 255 - ((255 - luminance) * alpha) / 255
      if (onPaper < threshold) bits[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7)
    }
  }
  return bits
}
