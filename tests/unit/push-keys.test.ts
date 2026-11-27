import { describe, it, expect } from 'vitest'
import { urlBase64ToUint8Array } from '@/lib/push/keys'

describe('urlBase64ToUint8Array', () => {
  it('decodes URL-safe base64 without padding', () => {
    expect(Array.from(urlBase64ToUint8Array('-_8'))).toEqual([0xfb, 0xff])
  })

  it('turns a VAPID public key into its 65 bytes', () => {
    const bytes = Uint8Array.from({ length: 65 }, (_, i) => i)
    const key = Buffer.from(bytes).toString('base64url')
    expect(Array.from(urlBase64ToUint8Array(key))).toEqual(Array.from(bytes))
  })
})
