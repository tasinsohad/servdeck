import { describe, it, expect } from 'vitest'
import { IMAGE_ERRORS, MAX_IMAGE_BYTES, detectImageType, imagePath, publicImageUrl, readImage } from '@/lib/images'

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]
const WEBP = [0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]

describe('detectImageType', () => {
  it.each([
    ['PNG', PNG, 'image/png'],
    ['JPEG', JPEG, 'image/jpeg'],
    ['WebP', WEBP, 'image/webp'],
  ])('recognises %s by its bytes', (_name, bytes, type) => {
    expect(detectImageType(new Uint8Array(bytes))).toBe(type)
  })

  it('rejects anything else (text, GIF)', () => {
    expect(detectImageType(new TextEncoder().encode('just some text'))).toBeNull()
    expect(detectImageType(new TextEncoder().encode('GIF89a......'))).toBeNull()
  })
})

describe('readImage', () => {
  it.each([
    ['nothing', null],
    ['an empty file input', new File([], '')],
  ])('asks for a file when given %s', async (_name, value) => {
    expect(await readImage(value)).toEqual({ ok: false, error: IMAGE_ERRORS.missing })
  })

  it('refuses files over 5 MB', async () => {
    const big = new Uint8Array(MAX_IMAGE_BYTES + 1)
    big.set(PNG)
    expect(await readImage(new File([big], 'big.png', { type: 'image/png' }))).toEqual({
      ok: false,
      error: IMAGE_ERRORS.tooBig,
    })
  })

  it('trusts the bytes, not the claimed type', async () => {
    const fake = new File([new TextEncoder().encode('not an image')], 'fake.png', { type: 'image/png' })
    expect(await readImage(fake)).toEqual({ ok: false, error: IMAGE_ERRORS.wrongType })
  })

  it('returns the bytes, content type and extension of a real image', async () => {
    const result = await readImage(new File([new Uint8Array(JPEG)], 'photo', { type: 'application/octet-stream' }))
    expect(result).toMatchObject({ ok: true, contentType: 'image/jpeg', ext: 'jpg' })
    expect(result.ok && result.bytes.length).toBe(JPEG.length)
  })
})

describe('imagePath', () => {
  it('puts images in the restaurant folder under a random name', () => {
    expect(imagePath('r-1', 'items', 'png')).toMatch(/^r-1\/items\/[0-9a-f-]{36}\.png$/)
  })
})

describe('publicImageUrl', () => {
  it('builds the public URL of an object in the menu-images bucket', () => {
    expect(publicImageUrl('r-1/logo/a.webp', 'https://abc.supabase.co/')).toBe(
      'https://abc.supabase.co/storage/v1/object/public/menu-images/r-1/logo/a.webp',
    )
  })
})
