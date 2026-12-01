import type { StaffText } from '../en'

export const account: StaffText['account'] = {
  language: 'ভাষা',
  english: 'English',
  bangla: 'বাংলা',
  restaurantDefault: (name) => `রেস্টুরেন্টের ডিফল্ট (${name})`,
  languageSaved: 'ভাষা বদলানো হয়েছে',
  setPasswordTitle: 'আপনার পাসওয়ার্ড দিন',
  setPasswordIntro: (name) => `${name}, ম্যানেজারের দেওয়া অস্থায়ী পাসওয়ার্ডের বদলে নিজের পাসওয়ার্ড দিন।`,
  profileMenuLabel: 'অ্যাকাউন্ট মেনু',
  mySettings: 'সেটিংস',
  preferencesTitle: 'পছন্দসমূহ',
  restaurantSettings: 'রেস্টুরেন্টের সেটিংস',
}
