// Downloads of one card, in the browser. The SVG is saved as it is; the PNG is the SVG drawn on a canvas at
// print resolution. Only call these from event handlers (they use the DOM).

export const PRINT_DPI = 300

/** Pixels for a card of this size at PRINT_DPI. */
export function pngSize(widthMm: number, heightMm: number): { width: number; height: number } {
  const px = (mm: number) => Math.round((mm / 25.4) * PRINT_DPI)
  return { width: px(widthMm), height: px(heightMm) }
}

/** A safe file name for a card: qr-<label>, anything but letters (any script), digits, - and _ turned into -. */
export function cardFileName(label: string): string {
  return `qr-${label.replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'card'}`
}

function save(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function downloadSvg(svg: string, fileName: string) {
  save(new Blob([svg], { type: 'image/svg+xml' }), `${fileName}.svg`)
}

/** Draws the card SVG on a canvas at 300 dpi (transparent outside the card, e.g. round sticker corners). */
export async function svgToPng(svg: string, widthMm: number, heightMm: number): Promise<Blob> {
  const { width, height } = pngSize(widthMm, heightMm)
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const image = new Image(width, height)
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('canvas unavailable')
    context.drawImage(image, 0, 0, width, height)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('png export failed'))), 'image/png'),
    )
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function downloadPng(svg: string, widthMm: number, heightMm: number, fileName: string) {
  save(await svgToPng(svg, widthMm, heightMm), `${fileName}.png`)
}
