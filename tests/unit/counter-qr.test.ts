import { describe, it, expect } from 'vitest'
import { counterUrl, tableUrl } from '@/lib/site'
import { translateMessage } from '@/lib/i18n/staff/messages'

describe('the counter QR', () => {
  it('opens /p/<code> on the same site as table codes', () => {
    expect(counterUrl('abc123', 'http://192.168.1.5:3000/')).toBe('http://192.168.1.5:3000/p/abc123')
    expect(tableUrl('abc123', 'http://192.168.1.5:3000')).toBe('http://192.168.1.5:3000/t/abc123')
  })
  it('says a new code was made, in Bangla too', () => {
    expect(
      translateMessage('bn', 'New takeaway code made. Print the new Takeaway QR card: the old one no longer works.'),
    ).toBe('নতুন টেকঅ্যাওয়ে কোড তৈরি হয়েছে। নতুন টেকঅ্যাওয়ে QR কার্ড প্রিন্ট করুন: পুরনোটি আর কাজ করবে না।')
  })
})
