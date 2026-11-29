export const MENU_IMAGES_BUCKET = 'menu-images'
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024
/** How the browser shrinks a big photo before upload (components/photo-picker.tsx): plenty for a phone screen. */
export const DISH_PHOTO = { maxEdge: 1600, type: 'image/jpeg' } as const
/** Logos keep their transparency (WebP). */
export const LOGO_IMAGE = { maxEdge: 1024, type: 'image/webp' } as const

/** Payment QR codes stay PNG: lossless, so the squares stay sharp enough to scan. */
export const QR_IMAGE = { maxEdge: 1024, type: 'image/png' } as const

/** Folders of a restaurant: dish photos, the logo and payment QR codes (menu-images), menu photos for AI import (menu-imports). */
export type ImageKind = 'items' | 'logo' | 'imports' | 'payments'
export type ImageContentType = 'image/jpeg' | 'image/png' | 'image/webp'
export type ImageFile = { bytes: Uint8Array; contentType: ImageContentType; ext: 'jpg' | 'png' | 'webp' }
export type ImageResult = ({ ok: true } & ImageFile) | { ok: false; error: string }

export const IMAGE_ERRORS = {
  missing: 'Choose an image to upload',
  tooBig: 'Images must be 4 MB or smaller',
  wrongType: 'Upload a JPEG, PNG or WebP image',
} as const

const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const

/** Identifies JPEG, PNG and WebP by their file signature (the browser's claimed type can lie). */
export function detectImageType(bytes: Uint8Array): ImageContentType | null {
  const startsWith = (signature: number[], offset = 0) => signature.every((byte, i) => bytes[offset + i] === byte)
  if (startsWith([0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp'
  return null
}

type FileLike = { size: number; arrayBuffer(): Promise<ArrayBuffer> }

function isFileLike(value: unknown): value is FileLike {
  return typeof value === 'object' && value !== null && 'size' in value && 'arrayBuffer' in value
}

/** Checks an uploaded form value: present, at most 4 MB, and really a JPEG, PNG or WebP. */
export async function readImage(value: unknown): Promise<ImageResult> {
  if (!isFileLike(value) || value.size === 0) return { ok: false, error: IMAGE_ERRORS.missing }
  if (value.size > MAX_IMAGE_BYTES) return { ok: false, error: IMAGE_ERRORS.tooBig }
  const bytes = new Uint8Array(await value.arrayBuffer())
  const contentType = detectImageType(bytes)
  if (!contentType) return { ok: false, error: IMAGE_ERRORS.wrongType }
  return { ok: true, bytes, contentType, ext: EXTENSIONS[contentType] }
}

/** `<restaurant_id>/<kind>/<uuid>.<ext>` — the storage policies only allow a manager's own folder. */
export function imagePath(restaurantId: string, kind: ImageKind, ext: ImageFile['ext']): string {
  return `${restaurantId}/${kind}/${crypto.randomUUID()}.${ext}`
}

export function publicImageUrl(path: string, base: string = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''): string {
  return `${base.replace(/\/+$/, '')}/storage/v1/object/public/${MENU_IMAGES_BUCKET}/${path}`
}
