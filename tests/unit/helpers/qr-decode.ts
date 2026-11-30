import jsQR from 'jsqr'
import sharp from 'sharp'

/**
 * Rasterises an SVG with sharp (librsvg; sharp is already a dependency) and reads it back with jsQR. `widthPx` sets
 * the raster width (a card's height follows its viewBox). `half` decodes only the top or bottom half: a tent card
 * carries two codes, and the top one is upside down. Returns the decoded text or null.
 */
export async function decodeSvg(svg: string, widthPx = 400, half?: 'top' | 'bottom'): Promise<string | null> {
  // A bare code has only a viewBox: give it a size. A card carries its size in mm (rendered at 300 dpi).
  const root = svg.slice(0, svg.indexOf('>'))
  const sized = / width="/.test(root) ? svg : svg.replace(/^<svg /, `<svg width="${widthPx}" height="${widthPx}" `)
  let image = sharp(await sharp(Buffer.from(sized), { density: 300 }).resize({ width: widthPx }).png().toBuffer())
  if (half) {
    const { width = 0, height = 0 } = await image.metadata()
    const top = half === 'top' ? 0 : Math.floor(height / 2)
    image = image.extract({ left: 0, top, width, height: Math.floor(height / 2) })
    if (half === 'top') image = sharp(await image.png().toBuffer()).rotate(180)
  }
  const { data, info } = await image.flatten({ background: '#ffffff' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), info.width, info.height)?.data ?? null
}

/** A plain dark square as a PNG data: URI: the worst case for a logo in the middle of a code. */
export async function testLogo(): Promise<string> {
  const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#1f2937' } }).png().toBuffer()
  return `data:image/png;base64,${png.toString('base64')}`
}
