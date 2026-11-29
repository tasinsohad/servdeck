import { describe, it, expect, vi, beforeEach } from 'vitest'
import sharp from 'sharp'

vi.mock('server-only', () => ({}))

import { JPEG_QUALITY, MAX_IMAGE_BASE64_BYTES, MAX_LONG_EDGE, prepareMenuImage } from '@/lib/ai/image-prep'

/** A generated test image (no fixture files): a flat colour of the given size. */
async function png(width: number, height: number): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({ create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } } }).png().toBuffer(),
  )
}

async function sizeOf(base64: string) {
  const meta = await sharp(Buffer.from(base64, 'base64')).metadata()
  return { width: meta.width, height: meta.height, format: meta.format }
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('prepareMenuImage', () => {
  it('shrinks a large photo to 2576 px on the long edge and sends it as JPEG', async () => {
    const result = await prepareMenuImage(await png(3600, 1200), 'image/png')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.image.mediaType).toBe('image/jpeg')
    expect(await sizeOf(result.image.data)).toEqual({ width: MAX_LONG_EDGE, height: 859, format: 'jpeg' })
    expect(result.image.data.length).toBeLessThan(MAX_IMAGE_BASE64_BYTES)
  })

  it('keeps a tall photo upright within the limit too, and never enlarges a small one', async () => {
    const tall = await prepareMenuImage(await png(1000, 3000), 'image/png')
    expect(tall.ok && (await sizeOf(tall.image.data))).toEqual({ width: 859, height: MAX_LONG_EDGE, format: 'jpeg' })
    const small = await prepareMenuImage(await png(64, 48), 'image/png')
    expect(small.ok && (await sizeOf(small.image.data))).toEqual({ width: 64, height: 48, format: 'jpeg' })
  })

  it('re-encodes at quality 85, and tries once more smaller when that is still too big', async () => {
    const resize = vi.fn(async (_bytes: Uint8Array, quality: number) =>
      quality === JPEG_QUALITY ? new Uint8Array(MAX_IMAGE_BASE64_BYTES) : new Uint8Array([0xff, 0xd8, 0xff, 1]),
    )
    const result = await prepareMenuImage(new Uint8Array([1]), 'image/webp', { resize })
    expect(resize.mock.calls.map((call) => call[1])).toEqual([85, 70])
    expect(result).toEqual({ ok: true, image: { data: Buffer.from([0xff, 0xd8, 0xff, 1]).toString('base64'), mediaType: 'image/jpeg' } })
  })

  it('refuses a photo that stays over 5 MB as base64', async () => {
    const resize = async () => new Uint8Array(MAX_IMAGE_BASE64_BYTES)
    expect(await prepareMenuImage(new Uint8Array([1]), 'image/png', { resize })).toEqual({ ok: false, reason: 'too_large' })
  })

  it('a file that does not decode is unreadable', async () => {
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
    expect(await prepareMenuImage(bytes, 'image/png')).toEqual({ ok: false, reason: 'unreadable' })
  })

  describe('without sharp', () => {
    it('sends the original when its base64 fits the 5 MB limit', async () => {
      const bytes = await png(20, 10)
      expect(await prepareMenuImage(bytes, 'image/png', { resize: null })).toEqual({
        ok: true,
        image: { data: Buffer.from(bytes).toString('base64'), mediaType: 'image/png' },
      })
    })

    it('refuses a photo whose base64 would pass 5 MB (a 4 MB upload is about 5.3 MB as base64)', async () => {
      const fits = new Uint8Array((MAX_IMAGE_BASE64_BYTES / 4) * 3)
      expect((await prepareMenuImage(fits, 'image/jpeg', { resize: null })).ok).toBe(true)
      const four = new Uint8Array(4 * 1024 * 1024)
      expect(await prepareMenuImage(four, 'image/jpeg', { resize: null })).toEqual({ ok: false, reason: 'too_large' })
    })
  })
})
