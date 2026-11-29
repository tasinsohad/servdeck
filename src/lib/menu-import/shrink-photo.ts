// Menu photos straight off a phone are often 4–12 MB and 4000+ px wide: over the 4 MB upload limit, and far more
// than the reader uses (the server re-encodes every photo to JPEG with a long edge of at most 2576 px anyway). So the
// browser does the same first: big or oversized photos become a JPEG of at most 2576 px, quality 0.85. Browser only.

/** The server's own limit (src/lib/ai/image-prep.ts): no detail is lost by shrinking to it here. */
export const PHOTO_LONG_EDGE = 2576
const JPEG_QUALITY = 0.85
/** Smaller photos within the long edge go as they are. */
const SHRINK_OVER_BYTES = 1.5 * 1024 * 1024

/** The scaled size: the long edge at most `max`, the shape kept, never enlarged. */
export function fitWithin(width: number, height: number, max: number = PHOTO_LONG_EDGE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** "IMG_1234.HEIC" → "IMG_1234.jpg" */
export function jpegName(name: string): string {
  const base = name.replace(/\.[^.]*$/, '') || 'menu-photo'
  return `${base}.jpg`
}

export type ShrinkOptions = {
  /** Longest side in pixels (default PHOTO_LONG_EDGE, the menu reader's). */
  maxEdge?: number
  /** JPEG (default), WebP (keeps transparency: logos) or lossless PNG (QR codes, on white). */
  type?: 'image/jpeg' | 'image/webp' | 'image/png'
}

/** "IMG_1234.HEIC" → "IMG_1234.webp" */
function renamed(name: string, type: 'image/jpeg' | 'image/webp' | 'image/png'): string {
  if (type === 'image/jpeg') return jpegName(name)
  return jpegName(name).replace(/\.jpg$/, type === 'image/webp' ? '.webp' : '.png')
}

/**
 * The photo to upload: the file itself when it is already small enough, otherwise a JPEG (or WebP) within maxEdge.
 * A photo the browser cannot decode (e.g. HEIC outside Safari) is returned unchanged; the server says why it refuses.
 */
export async function shrinkPhoto(file: File, options: ShrinkOptions = {}): Promise<File> {
  const maxEdge = options.maxEdge ?? PHOTO_LONG_EDGE
  const type = options.type ?? 'image/jpeg'
  let bitmap: ImageBitmap
  try {
    // from-image: a phone photo taken upright stays upright.
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    return file
  }
  try {
    const size = fitWithin(bitmap.width, bitmap.height, maxEdge)
    const resized = size.width !== bitmap.width || size.height !== bitmap.height
    if (!resized && file.size <= SHRINK_OVER_BYTES && file.type !== 'image/heic' && file.type !== 'image/heif') return file
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const context = canvas.getContext('2d')
    if (!context) return file
    if (type !== 'image/webp') {
      // JPEG has no transparency, and a QR code needs a light background: a white page behind a transparent PNG.
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, size.width, size.height)
    }
    context.drawImage(bitmap, 0, 0, size.width, size.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, JPEG_QUALITY))
    // A browser without WebP encoding hands back PNG: keep the original then.
    if (!blob || blob.type !== type || (!resized && blob.size >= file.size)) return file
    return new File([blob], renamed(file.name, type), { type, lastModified: file.lastModified })
  } finally {
    bitmap.close()
  }
}
