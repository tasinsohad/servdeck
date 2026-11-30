import type { StaffText } from '../en'

export const takeOrder: StaffText['takeOrder'] = {
  takeOrder: 'অর্ডার নিন',
  panelTitle: (name) => `অর্ডার নিন · ${name}`,
  panelHint: 'সরাসরি কিচেনে যাবে।',
  freeTables: 'খালি টেবিল',
  freeTablesHint: 'এখনও কোনো ট্যাব খোলা নেই। অর্ডার নিলে একটি খুলবে।',
  takeOrderFor: (name) => `অর্ডার নিন: ${name}`,
  loadingMenu: 'মেনু লোড হচ্ছে…',
  emptyMenu: 'মেনুতে এখনও কোনো খাবার নেই।',
  paused: 'এখন অর্ডার নেওয়া বন্ধ আছে।',
  soldOut: 'শেষ',
  add: 'যোগ করুন',
  addDish: (name) => `${name} যোগ করুন`,
  groupRule: (min, max) =>
    min === 0
      ? max === 1
        ? 'ঐচ্ছিক'
        : `ঐচ্ছিক · সর্বোচ্চ ${max}টি`
      : min === max
        ? min === 1
          ? 'আবশ্যক'
          : `${min}টি বেছে নিন`
        : `${min} থেকে ${max}টি বেছে নিন`,
  none: 'কিছু না',
  chooseAtLeast: (group, min) =>
    min === 1 ? `${group}-এর জন্য একটি অপশন বেছে নিন` : `${group}-এর জন্য কমপক্ষে ${min}টি বেছে নিন`,
  chooseAtMost: (group, max) => `${group}-এর জন্য সর্বোচ্চ ${max}টি বেছে নিন`,
  quantity: 'পরিমাণ',
  decrease: 'পরিমাণ কমান',
  increase: 'পরিমাণ বাড়ান',
  noteLabel: 'কিচেনের জন্য নোট (ঐচ্ছিক)',
  notePlaceholder: 'যেমন: ঝাল কম',
  addToOrder: (price) => `অর্ডারে যোগ করুন · ${price}`,
  back: 'মেনুতে ফিরুন',
  thisOrder: 'এই অর্ডার',
  noDishesYet: 'এখনও কোনো খাবার নেই। কোনো খাবারের পাশে যোগ করুন চাপুন।',
  decreaseLine: (name) => `${name} কমান`,
  increaseLine: (name) => `${name} বাড়ান`,
  removeLine: (name) => `${name} সরান`,
  note: (text) => `নোট: ${text}`,
  total: 'মোট',
  placeOrder: 'অর্ডার দিন',
  placing: 'অর্ডার যাচ্ছে…',
  lineGone: 'মেনুতে আর নেই: সরিয়ে দিন',
  lineSoldOut: 'শেষ হয়ে গেছে: সরিয়ে দিন',
  lineOptionsChanged: 'অপশন বদলে গেছে: সরিয়ে আবার যোগ করুন',
  lineTooMany: (max) => `একবারে সর্বোচ্চ ${max}টি`,
}
