import { describe, it, expect } from 'vitest'
import { staffText } from '@/lib/i18n/staff'

const en = staffText('en').import
const bn = staffText('bn').import

describe('import screen texts in English', () => {
  it('counts flagged prices', () => {
    expect(en.flagsMessage(1)).toBe('1 price needs checking')
    expect(en.flagsMessage(2)).toBe('2 prices need checking')
  })
  it('counts dishes in categories', () => {
    expect(en.checkDescription(4, 2)).toBe('4 dishes in 2 categories. Nothing goes on your menu until you choose Add to menu.')
    expect(en.checkDescription(1, 1)).toBe('1 dish in 1 category. Nothing goes on your menu until you choose Add to menu.')
    expect(en.dishCount(1)).toBe('1 dish')
    expect(en.dishCount(3)).toBe('3 dishes')
  })
  it('says how many dishes are ready', () => {
    expect(en.readyMessage(1)).toBe('1 dish is ready to add. Imported dishes go on the menu as available. Add a photo to any dish above, or later from its Edit page.')
    expect(en.readyMessage(4)).toBe('4 dishes are ready to add. Imported dishes go on the menu as available. Add a photo to any dish above, or later from its Edit page.')
  })
  it('says how many photos', () => {
    expect(en.photosUploaded(1)).toBe('1 photo uploaded')
    expect(en.photosUploaded(3)).toBe('3 photos uploaded')
    expect(en.photosReady(1)).toBe('1 photo ready')
    expect(en.photosReady(2)).toBe('2 photos ready')
    expect(en.dishPhotosSaved(1)).toBe('1 dish photo is saved with the dishes.')
    expect(en.dishPhotosSaved(2)).toBe('2 dish photos are saved with the dishes.')
    expect(en.photosMissed(1)).toBe("1 dish photo could not be saved. Add it from the dish's Edit page.")
    expect(en.photosMissed(2)).toBe("2 dish photos could not be saved. Add them from the dish's Edit page.")
  })
  it('labels every status chip', () => {
    expect(en.chipLabels).toEqual({
      pending: 'Reading',
      processing: 'Reading',
      ready: 'Ready to check',
      failed: 'Failed',
      applied: 'Added to menu',
      discarded: 'Discarded',
    })
  })
})

describe('import screen texts in Bangla', () => {
  it('counts flagged prices', () => {
    expect(bn.flagsMessage(1)).toBe('1টি দাম দেখে নিতে হবে')
    expect(bn.flagsMessage(3)).toBe('3টি দাম দেখে নিতে হবে')
  })
  it('counts dishes in categories', () => {
    expect(bn.checkDescription(1, 1)).toBe('1টি ক্যাটাগরিতে 1টি খাবার। আপনি "মেনুতে যোগ করুন" না চাপা পর্যন্ত কিছুই মেনুতে যাবে না।')
    expect(bn.checkDescription(12, 3)).toBe('3টি ক্যাটাগরিতে 12টি খাবার। আপনি "মেনুতে যোগ করুন" না চাপা পর্যন্ত কিছুই মেনুতে যাবে না।')
    expect(bn.dishCount(3)).toBe('3টি খাবার')
  })
  it('says how many dishes are ready', () => {
    expect(bn.readyMessage(1)).toBe('1টি খাবার যোগ করার জন্য তৈরি। ইমপোর্ট করা খাবার মেনুতে "পাওয়া যাচ্ছে" হিসেবে যোগ হয়। উপরের যেকোনো খাবারে ছবি যোগ করুন, অথবা পরে তার এডিট পেজ থেকে করুন।')
    expect(bn.readyMessage(6)).toBe('6টি খাবার যোগ করার জন্য তৈরি। ইমপোর্ট করা খাবার মেনুতে "পাওয়া যাচ্ছে" হিসেবে যোগ হয়। উপরের যেকোনো খাবারে ছবি যোগ করুন, অথবা পরে তার এডিট পেজ থেকে করুন।')
  })
  it('says how many photos', () => {
    expect(bn.photosUploaded(3)).toBe('3টি ছবি আপলোড হয়েছে')
    expect(bn.photosReady(2)).toBe('2টি ছবি তৈরি')
    expect(bn.dishPhotosSaved(2)).toBe('2টি খাবারের ছবি খাবারগুলোর সাথে সেভ হবে।')
    expect(bn.photosMissed(1)).toBe('1টি খাবারের ছবি সেভ করা যায়নি। খাবারের এডিট পেজ থেকে ছবিগুলো যোগ করুন।')
    expect(bn.photosMissed(2)).toBe('2টি খাবারের ছবি সেভ করা যায়নি। খাবারের এডিট পেজ থেকে ছবিগুলো যোগ করুন।')
  })
  it('labels every status chip', () => {
    expect(Object.keys(bn.chipLabels)).toEqual(Object.keys(en.chipLabels))
    expect(bn.chipLabels.ready).toBe('দেখে নেওয়ার জন্য তৈরি')
    expect(bn.chipLabels.applied).toBe('মেনুতে যোগ হয়েছে')
  })
})
