import { describe, it, expect } from 'vitest'
import { PHOTO_LONG_EDGE, fitWithin, jpegName } from '@/lib/menu-import/shrink-photo'

describe('fitWithin', () => {
  it('shrinks a phone photo to the server’s long edge, keeping its shape', () => {
    expect(PHOTO_LONG_EDGE).toBe(2576)
    expect(fitWithin(4032, 3024)).toEqual({ width: 2576, height: 1932 })
    expect(fitWithin(3024, 4032)).toEqual({ width: 1932, height: 2576 })
  })

  it('never enlarges a small photo', () => {
    expect(fitWithin(1200, 900)).toEqual({ width: 1200, height: 900 })
    expect(fitWithin(1, 1)).toEqual({ width: 1, height: 1 })
  })
})

describe('jpegName', () => {
  it('gives the shrunk photo a .jpg name', () => {
    expect(jpegName('IMG_1234.HEIC')).toBe('IMG_1234.jpg')
    expect(jpegName('menu page.png')).toBe('menu page.jpg')
    expect(jpegName('.png')).toBe('menu-photo.jpg')
  })
})
