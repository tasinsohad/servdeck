import { createHmac } from 'node:crypto'

// RFC 6238 TOTP for the admin e2e specs: they enrol a real authenticator factor and type its codes, so the
// tests need what an authenticator app computes. node:crypto only, no dependency.

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** RFC 4648 base32 (authenticator setup keys) → bytes. Spaces, padding and case are ignored. */
export function base32Decode(input: string): Buffer {
  const bytes: number[] = []
  let bits = 0
  let value = 0
  for (const char of input.replace(/[\s=]/g, '').toUpperCase()) {
    const index = ALPHABET.indexOf(char)
    if (index === -1) throw new Error(`not a base32 character: ${char}`)
    value = ((value << 5) | index) & 0xfff // at most 12 bits are ever pending
    bits += 5
    if (bits >= 8) {
      bytes.push((value >> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(bytes)
}

/** The code an authenticator app shows at `timeMs` (HMAC-SHA1, 30-second steps). */
export function totp(secret: string, timeMs: number = Date.now(), digits = 6): string {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(timeMs / 1000 / 30)))
  const hmac = createHmac('sha1', base32Decode(secret)).update(counter).digest()
  const offset = hmac[hmac.length - 1] & 0x0f
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits
  return String(code).padStart(digits, '0')
}
