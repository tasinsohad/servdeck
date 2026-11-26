export function newQrCode(): string {
  return crypto.randomUUID().replaceAll('-', '')
}

// No look-alike characters (I, O, l, o, 0, 1): staff read these off a screen.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789' // 56 chars

export function newTempPassword(length = 10): string {
  let out = ''
  while (out.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length))) {
      // 224 = 4 × 56: discarding bytes ≥ 224 removes modulo bias
      if (byte < 224 && out.length < length) out += ALPHABET[byte % ALPHABET.length]
    }
  }
  return out
}
