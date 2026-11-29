import 'server-only'
import type { ImageContentType } from '@/lib/images'
import type { MenuImage } from './types'

// Every menu photo is shrunk and re-encoded on the server before any provider sees it: the long edge at most
// 2576 px (Claude Opus 5.5 reads at most that much; more only costs tokens), JPEG at quality 85, turned upright from
// its EXIF orientation and with its metadata (GPS and the rest) left out. A 4 MB phone photo becomes a few hundred
// KB, far under Anthropic's 5 MB limit per image (counted on the base64 text). If sharp cannot load, the original is
// sent only when its base64 fits that limit.

export const MAX_LONG_EDGE = 2576
export const JPEG_QUALITY = 85
/** A second, smaller try for the rare photo still too big at quality 85. */
const FALLBACK_QUALITY = 70
/** Anthropic's per-image limit, on the base64 text. */
export const MAX_IMAGE_BASE64_BYTES = 5 * 1024 * 1024

type Resize = (bytes: Uint8Array, quality: number) => Promise<Uint8Array>
export type PrepareDeps = { resize?: Resize | null }

export type PreparedImage = { ok: true; image: MenuImage } | { ok: false; reason: 'too_large' | 'unreadable' }

let sharpResize: Promise<Resize | null> | null = null

/** sharp (Next's optional image dependency), loaded once; null when it cannot load on this machine. */
function loadSharpResize(): Promise<Resize | null> {
  sharpResize ??= import('sharp').then(
    ({ default: sharp }) =>
      async (bytes: Uint8Array, quality: number) =>
        new Uint8Array(
          await sharp(bytes, { limitInputPixels: 100_000_000 })
            .rotate()
            .resize({ width: MAX_LONG_EDGE, height: MAX_LONG_EDGE, fit: 'inside', withoutEnlargement: true })
            .jpeg({ quality, mozjpeg: true })
            .toBuffer(),
        ),
    (error: unknown) => {
      console.error('sharp unavailable, menu photos are sent as uploaded', error instanceof Error ? error.name : typeof error)
      return null
    },
  )
  return sharpResize
}

const base64Length = (bytes: number) => Math.ceil(bytes / 3) * 4

function asImage(bytes: Uint8Array, mediaType: ImageContentType): PreparedImage {
  if (base64Length(bytes.byteLength) > MAX_IMAGE_BASE64_BYTES) return { ok: false, reason: 'too_large' }
  return { ok: true, image: { data: Buffer.from(bytes).toString('base64'), mediaType } }
}

/**
 * One uploaded photo (its type already checked from the file signature) → what the reader sends. `deps.resize`: a
 * stand-in for tests (null = sharp is missing).
 */
export async function prepareMenuImage(
  bytes: Uint8Array,
  mediaType: ImageContentType,
  deps: PrepareDeps = {},
): Promise<PreparedImage> {
  const resize = deps.resize === undefined ? await loadSharpResize() : deps.resize
  if (!resize) return asImage(bytes, mediaType)
  let jpeg: Uint8Array
  try {
    jpeg = await resize(bytes, JPEG_QUALITY)
    if (base64Length(jpeg.byteLength) > MAX_IMAGE_BASE64_BYTES) jpeg = await resize(bytes, FALLBACK_QUALITY)
  } catch (error) {
    // A file with an image signature that does not decode (cut off, or not really an image).
    console.error('menu photo could not be decoded', error instanceof Error ? error.name : typeof error)
    return { ok: false, reason: 'unreadable' }
  }
  return asImage(jpeg, 'image/jpeg')
}
