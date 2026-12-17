import { banglaEnabled } from './languages'

export type Lang = 'en' | 'bn'

export const LANG_COOKIE = 'lang'

export function isLang(value: unknown): value is Lang {
  return value === 'en' || value === 'bn'
}

/**
 * The customer's language: English when Bangla is not offered (see languages.ts). Otherwise the `lang` cookie if set,
 * then whichever of Bengali or English the browser ranks higher in Accept-Language, otherwise English.
 */
export function pickLang(cookie: string | undefined, acceptLanguage: string | null | undefined): Lang {
  if (!banglaEnabled()) return 'en'
  if (isLang(cookie)) return cookie
  const ranked = (acceptLanguage ?? '')
    .split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';')
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='))
      const quality = q ? Number(q.slice(2)) : 1
      return { primary: tag.trim().toLowerCase().split('-')[0], quality: Number.isFinite(quality) ? quality : 0, index }
    })
    .filter((entry) => entry.quality > 0)
    .sort((a, b) => b.quality - a.quality || a.index - b.index)
  const preferred = ranked.find((entry) => entry.primary === 'bn' || entry.primary === 'en')
  return preferred?.primary === 'bn' ? 'bn' : 'en'
}

/** Bangla text when there is some, otherwise the English text. */
export function localized(lang: Lang, en: string, bn: string): string {
  return lang === 'bn' && bn.trim() !== '' ? bn : en
}

export type Dictionary = {
  languageLabel: string
  sections: string
  dineIn: string
  takeaway: string
  averageWait: string
  waitMinutes: (n: number) => string
  noLogin: string
  optionsChip: string
  unavailable: string
  itemsCount: (n: number) => string
  viewCartWord: string
  table: (label: string) => string
  logoAlt: (name: string) => string
  pausedBanner: string
  emptyMenu: string
  unavailableToday: string
  add: string
  addDish: (name: string) => string
  groupRule: (min: number, max: number) => string
  none: string
  chooseAtLeast: (group: string, min: number) => string
  chooseAtMost: (group: string, max: number) => string
  quantity: string
  decrease: string
  increase: string
  noteLabel: string
  notePlaceholder: string
  addToCart: (price: string) => string
  close: string
  added: string
  viewCart: (count: number, total: string) => string
  yourCart: string
  cartEmpty: string
  note: (text: string) => string
  decreaseItem: (name: string) => string
  increaseItem: (name: string) => string
  removeItem: (name: string) => string
  remove: string
  total: string
  cartChanged: string
  codeInactive: string
  askStaff: string
  restaurantUnavailable: (name: string) => string
  // Ordering
  placeOrder: string
  placingOrder: string
  orderingPaused: string
  lineGone: string
  lineSoldOut: string
  lineOptionsChanged: string
  lineTooMany: (max: number) => string
  linesRejected: string
  orderTooSoon: string
  orderRateLimited: string
  orderInactive: string
  orderFailed: string
  orderNetwork: string
  // My table
  myTable: string
  menuLink: string
  noOrdersYet: string
  round: (n: number) => string
  orderNumber: (n: number) => string
  progress: string
  stepPlaced: string
  stepPreparing: string
  stepReady: string
  stepServed: string
  waitingForConfirm: string
  rejected: (reason: string) => string
  readyIn: (time: string) => string
  takingLonger: string
  totalSoFar: string
  subtotal: string
  discount: string
  serviceCharge: (rate: string) => string
  vat: (rate: string) => string
  includesVat: (amount: string) => string
  orderMore: string
  billSettled: string
  refreshFailed: string
  // Help
  help: string
  helpTitle: string
  helpWaiter: string
  helpBill: string
  helpWater: string
  helpNotified: string
  helpOnTheWay: string
  helpRequests: string
  helpTooSoon: string
  helpRateLimited: string
  helpInactive: string
  helpFailed: string
  // My table announcements
  orderUpdates: string
  roundNowStatus: (n: number, status: string) => string
  notAccepted: string
  // Counter takeaway QR (/p/<code> and /p/<code>/<token>)
  counterDetails: string
  customerName: string
  customerPhone: string
  counterNameHint: string
  invalidCustomerName: string
  invalidCustomerPhone: string
  parcelTitle: (no: number) => string
  parcelStagePlaced: string
  parcelStagePreparing: string
  parcelStageReady: string
  parcelStageCollected: string
  parcelPaid: string
  parcelPayAtCounter: string
  orderAnotherParcel: string
  lastParcelLink: (no: number) => string
  parcelNotFound: string
  parcelNotFoundHint: string
  parcelRefreshHint: string
  // Visit safety lock & built-in QR unlock scanner
  visitLockedSettledTitle: string
  visitLockedSettledBody: string
  visitLockedClosedTitle: string
  visitLockedIdleTitle: string
  visitLockedIdleBody: string
  scanQrToUnlock: string
  scanQrContinue: string
  scanQrModalTitle: string
  scanQrHint: string
  scanQrReading: string
  scanQrUnlocking: string
  scanQrInvalid: string
  scanQrInactive: string
  scanQrCameraDenied: string
  scanQrNoCamera: string
  scanQrFailed: string
  orderLocked: string
  helpLocked: string
}

const en: Dictionary = {
  languageLabel: 'Language',
  sections: 'Menu sections',
  dineIn: 'Servdeck Dine-in',
  takeaway: 'Takeaway',
  averageWait: 'Average wait',
  waitMinutes: (n) => `~${n} min`,
  noLogin: 'No login required',
  optionsChip: 'Options',
  unavailable: 'Unavailable',
  itemsCount: (n) => `${n} ${n === 1 ? 'item' : 'items'}`,
  viewCartWord: 'View cart',
  table: (label) => `Table ${label}`,
  logoAlt: (name) => `${name} logo`,
  pausedBanner: 'Ordering is paused right now. You can still browse the menu.',
  emptyMenu: 'The menu is being prepared. Please check back soon.',
  unavailableToday: 'Unavailable today',
  add: 'Add',
  addDish: (name) => `Add ${name}`,
  groupRule: (min, max) =>
    min === 0 ? `Optional · choose up to ${max}` : min === max ? `Required · choose ${min}` : `Required · choose ${min}–${max}`,
  none: 'None',
  chooseAtLeast: (group, min) => (min === 1 ? `Choose an option for ${group}` : `Choose at least ${min} for ${group}`),
  chooseAtMost: (group, max) => `Choose at most ${max} for ${group}`,
  quantity: 'Quantity',
  decrease: 'Decrease quantity',
  increase: 'Increase quantity',
  noteLabel: 'Note for the kitchen (optional)',
  notePlaceholder: 'e.g. no onions',
  addToCart: (price) => `Add to cart · ${price}`,
  close: 'Close',
  added: 'Added to cart',
  viewCart: (count, total) => `View cart · ${count} ${count === 1 ? 'item' : 'items'} · ${total}`,
  yourCart: 'Your cart',
  cartEmpty: 'Your cart is empty.',
  note: (text) => `Note: ${text}`,
  decreaseItem: (name) => `Decrease ${name}`,
  increaseItem: (name) => `Increase ${name}`,
  removeItem: (name) => `Remove ${name}`,
  remove: 'Remove',
  total: 'Total',
  cartChanged: 'Some items were removed from your cart because the menu changed.',
  codeInactive: 'This code is no longer active',
  askStaff: 'Please ask a staff member for help.',
  restaurantUnavailable: (name) => `${name} is temporarily unavailable`,
  placeOrder: 'Place order',
  placingOrder: 'Placing order…',
  orderingPaused: 'Ordering is paused',
  lineGone: 'No longer on the menu — please remove it',
  lineSoldOut: 'Sold out — please remove it',
  lineOptionsChanged: 'The options changed — remove it and add it again',
  lineTooMany: (max) => `Order at most ${max} at a time`,
  linesRejected: "Some items can't be ordered. Remove them and try again.",
  orderTooSoon: 'Please wait a few seconds before ordering again.',
  orderRateLimited: 'This table has placed many orders in a short time. Please ask a staff member.',
  orderInactive: "This table can't take orders right now. Please ask a staff member.",
  orderFailed: "Your order didn't go through. Please try again.",
  orderNetwork: "Couldn't reach the restaurant. Check your connection and try again.",
  myTable: 'My table',
  menuLink: 'Menu',
  noOrdersYet: 'No orders yet.',
  round: (n) => `Round ${n}`,
  orderNumber: (n) => `Order #${n}`,
  progress: 'Order progress',
  stepPlaced: 'Placed',
  stepPreparing: 'Preparing',
  stepReady: 'Ready',
  stepServed: 'Served',
  waitingForConfirm: 'Waiting for staff to confirm',
  rejected: (reason) => `Not accepted: ${reason}`,
  readyIn: (time) => `Ready in about ${time}`,
  takingLonger: 'Taking a little longer…',
  totalSoFar: 'Total so far',
  subtotal: 'Subtotal',
  discount: 'Discount',
  serviceCharge: (rate) => `Service charge ${rate}`,
  vat: (rate) => `VAT ${rate}`,
  includesVat: (amount) => `Includes VAT ${amount}`,
  orderMore: 'Order more',
  billSettled: 'Your bill is settled. Thank you!',
  refreshFailed: "Couldn't refresh. Trying again…",
  help: 'Help',
  helpTitle: 'How can we help?',
  helpWaiter: 'Call waiter',
  helpBill: 'Bring the bill',
  helpWater: 'Water',
  helpNotified: 'Waiter notified',
  helpOnTheWay: 'On the way',
  helpRequests: 'Help requests',
  helpTooSoon: 'Please wait a moment before calling again.',
  helpRateLimited: "You've called several times. A staff member will be with you soon.",
  helpInactive: "This table can't call for help right now. Please ask a staff member.",
  helpFailed: "Couldn't send. Check your connection and try again.",
  orderUpdates: 'Order updates',
  roundNowStatus: (n, status) => `Round ${n}: ${status}`,
  notAccepted: 'Not accepted',
  counterDetails: 'Your details',
  customerName: 'Your name',
  customerPhone: 'Phone (optional)',
  counterNameHint: 'So we can call out your parcel.',
  invalidCustomerName: 'Enter your name (up to 60 characters)',
  invalidCustomerPhone: 'Enter a phone number of 6 to 20 digits, or leave it empty',
  parcelTitle: (no) => `Parcel #${no}`,
  parcelStagePlaced: 'Sent to the kitchen',
  parcelStagePreparing: 'Preparing',
  parcelStageReady: 'Ready — collect at the counter',
  parcelStageCollected: 'Collected — thank you!',
  parcelPaid: 'Paid',
  parcelPayAtCounter: 'Pay at the counter',
  orderAnotherParcel: 'Order another parcel',
  lastParcelLink: (no) => `Track Parcel #${no}`,
  parcelNotFound: 'Parcel not found',
  parcelNotFoundHint: 'Scan the takeaway QR at the counter to start a new order.',
  parcelRefreshHint: 'Updates automatically.',
  visitLockedSettledTitle: 'Your bill is settled. Thank you!',
  visitLockedSettledBody:
    'To prevent accidental orders after you leave, ordering is closed for this visit. Scan the QR code on your table to start a new order.',
  visitLockedClosedTitle: 'This table visit has ended',
  visitLockedIdleTitle: 'Ordering paused after inactivity',
  visitLockedIdleBody:
    'This table has been quiet for a while. Scan the QR code on your table to continue ordering, or ask a waiter for help.',
  scanQrToUnlock: 'Scan table QR to order again',
  scanQrContinue: 'Scan table QR to continue',
  scanQrModalTitle: 'Scan table QR code',
  scanQrHint: 'Point your camera at the QR card on your table.',
  scanQrReading: 'Scanning for a table QR code…',
  scanQrUnlocking: 'Unlocking table…',
  scanQrInvalid: "That isn't a Servdeck table QR code. Point at the sticker on your table.",
  scanQrInactive: 'That table QR code is no longer active. Please ask a staff member.',
  scanQrCameraDenied: 'Camera permission is needed to scan the table QR. Allow camera access or ask a waiter for help.',
  scanQrNoCamera: 'Camera scanning is unavailable in this browser. Please open in Safari/Chrome or ask a staff member.',
  scanQrFailed: "Couldn't unlock right now. Please try again.",
  orderLocked: 'Ordering is locked for this visit. Scan the table QR code to start a new order.',
  helpLocked: 'This visit is locked. Scan the table QR code or ask a staff member.',
}

const bn: Dictionary = {
  languageLabel: 'ভাষা',
  sections: 'মেনুর বিভাগ',
  dineIn: 'Servdeck ডাইন-ইন',
  takeaway: 'টেকঅ্যাওয়ে',
  averageWait: 'গড় অপেক্ষা',
  waitMinutes: (n) => `~${n} মিনিট`,
  noLogin: 'লগইন লাগবে না',
  optionsChip: 'অপশন',
  unavailable: 'পাওয়া যাচ্ছে না',
  itemsCount: (n) => `${n}টি আইটেম`,
  viewCartWord: 'কার্ট দেখুন',
  table: (label) => `টেবিল ${label}`,
  logoAlt: (name) => `${name} লোগো`,
  pausedBanner: 'এই মুহূর্তে অর্ডার নেওয়া বন্ধ আছে। আপনি মেনু দেখতে পারেন।',
  emptyMenu: 'মেনু তৈরি হচ্ছে। একটু পরে আবার দেখুন।',
  unavailableToday: 'আজ পাওয়া যাচ্ছে না',
  add: 'যোগ করুন',
  addDish: (name) => `${name} যোগ করুন`,
  groupRule: (min, max) =>
    min === 0 ? `ঐচ্ছিক · সর্বোচ্চ ${max}টি` : min === max ? `আবশ্যক · ${min}টি বেছে নিন` : `আবশ্যক · ${min}–${max}টি বেছে নিন`,
  none: 'লাগবে না',
  chooseAtLeast: (group, min) => (min === 1 ? `${group}: একটি বেছে নিন` : `${group}: অন্তত ${min}টি বেছে নিন`),
  chooseAtMost: (group, max) => `${group}: সর্বোচ্চ ${max}টি বেছে নিন`,
  quantity: 'পরিমাণ',
  decrease: 'পরিমাণ কমান',
  increase: 'পরিমাণ বাড়ান',
  noteLabel: 'রান্নাঘরের জন্য নোট (ঐচ্ছিক)',
  notePlaceholder: 'যেমন: পেঁয়াজ ছাড়া',
  addToCart: (price) => `কার্টে যোগ করুন · ${price}`,
  close: 'বন্ধ করুন',
  added: 'কার্টে যোগ হয়েছে',
  viewCart: (count, total) => `কার্ট দেখুন · ${count}টি আইটেম · ${total}`,
  yourCart: 'আপনার কার্ট',
  cartEmpty: 'আপনার কার্ট খালি।',
  note: (text) => `নোট: ${text}`,
  decreaseItem: (name) => `${name} একটি কমান`,
  increaseItem: (name) => `${name} একটি বাড়ান`,
  removeItem: (name) => `${name} বাদ দিন`,
  remove: 'বাদ দিন',
  total: 'মোট',
  cartChanged: 'মেনু বদলে যাওয়ায় কিছু আইটেম আপনার কার্ট থেকে সরিয়ে দেওয়া হয়েছে।',
  codeInactive: 'এই কোডটি আর চালু নেই',
  askStaff: 'সাহায্যের জন্য একজন কর্মীকে বলুন।',
  restaurantUnavailable: (name) => `${name} সাময়িকভাবে বন্ধ আছে`,
  placeOrder: 'অর্ডার দিন',
  placingOrder: 'অর্ডার পাঠানো হচ্ছে…',
  orderingPaused: 'অর্ডার নেওয়া বন্ধ আছে',
  lineGone: 'এটি আর মেনুতে নেই — দয়া করে বাদ দিন',
  lineSoldOut: 'শেষ হয়ে গেছে — দয়া করে বাদ দিন',
  lineOptionsChanged: 'অপশন বদলে গেছে — বাদ দিয়ে আবার যোগ করুন',
  lineTooMany: (max) => `একবারে সর্বোচ্চ ${max}টি অর্ডার করা যায়`,
  linesRejected: 'কিছু আইটেম অর্ডার করা যাচ্ছে না। সেগুলো বাদ দিয়ে আবার চেষ্টা করুন।',
  orderTooSoon: 'আবার অর্ডার করার আগে কয়েক সেকেন্ড অপেক্ষা করুন।',
  orderRateLimited: 'এই টেবিল থেকে অল্প সময়ে অনেক অর্ডার এসেছে। একজন কর্মীকে বলুন।',
  orderInactive: 'এই টেবিল থেকে এখন অর্ডার নেওয়া যাচ্ছে না। একজন কর্মীকে বলুন।',
  orderFailed: 'আপনার অর্ডার যায়নি। আবার চেষ্টা করুন।',
  orderNetwork: 'রেস্টুরেন্টের সাথে যোগাযোগ করা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।',
  myTable: 'আমার টেবিল',
  menuLink: 'মেনু',
  noOrdersYet: 'এখনো কোনো অর্ডার নেই।',
  round: (n) => `রাউন্ড ${n}`,
  orderNumber: (n) => `অর্ডার #${n}`,
  progress: 'অর্ডারের অগ্রগতি',
  stepPlaced: 'অর্ডার হয়েছে',
  stepPreparing: 'তৈরি হচ্ছে',
  stepReady: 'প্রস্তুত',
  stepServed: 'পরিবেশন করা হয়েছে',
  waitingForConfirm: 'কর্মীর নিশ্চিত করার অপেক্ষায়',
  rejected: (reason) => `গ্রহণ করা হয়নি: ${reason}`,
  readyIn: (time) => `আনুমানিক ${time} বাকি`,
  takingLonger: 'আরেকটু সময় লাগছে…',
  totalSoFar: 'এ পর্যন্ত মোট',
  subtotal: 'সাবটোটাল',
  discount: 'ছাড়',
  serviceCharge: (rate) => `সার্ভিস চার্জ ${rate}`,
  vat: (rate) => `ভ্যাট ${rate}`,
  includesVat: (amount) => `ভ্যাটসহ ${amount}`,
  orderMore: 'আরও অর্ডার করুন',
  billSettled: 'আপনার বিল পরিশোধ হয়েছে। ধন্যবাদ!',
  refreshFailed: 'হালনাগাদ করা যায়নি। আবার চেষ্টা হচ্ছে…',
  help: 'সাহায্য',
  helpTitle: 'কীভাবে সাহায্য করতে পারি?',
  helpWaiter: 'ওয়েটার ডাকুন',
  helpBill: 'বিল আনুন',
  helpWater: 'পানি',
  helpNotified: 'ওয়েটারকে জানানো হয়েছে',
  helpOnTheWay: 'আসছেন',
  helpRequests: 'সাহায্যের অনুরোধ',
  helpTooSoon: 'আবার ডাকার আগে একটু অপেক্ষা করুন।',
  helpRateLimited: 'আপনি কয়েকবার ডেকেছেন। একজন কর্মী শিগগিরই আসছেন।',
  helpInactive: 'এই টেবিল থেকে এখন সাহায্য চাওয়া যাচ্ছে না। একজন কর্মীকে বলুন।',
  helpFailed: 'পাঠানো যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।',
  orderUpdates: 'অর্ডারের আপডেট',
  roundNowStatus: (n, status) => `রাউন্ড ${n}: ${status}`,
  notAccepted: 'গ্রহণ করা হয়নি',
  counterDetails: 'আপনার তথ্য',
  customerName: 'আপনার নাম',
  customerPhone: 'ফোন (ঐচ্ছিক)',
  counterNameHint: 'যাতে আমরা আপনার পার্সেল ডাকতে পারি।',
  invalidCustomerName: 'আপনার নাম লিখুন (সর্বোচ্চ 60 অক্ষর)',
  invalidCustomerPhone: '6 থেকে 20 অঙ্কের ফোন নম্বর লিখুন, অথবা খালি রাখুন',
  parcelTitle: (no) => `পার্সেল #${no}`,
  parcelStagePlaced: 'কিচেনে পাঠানো হয়েছে',
  parcelStagePreparing: 'তৈরি হচ্ছে',
  parcelStageReady: 'প্রস্তুত — কাউন্টার থেকে সংগ্রহ করুন',
  parcelStageCollected: 'সংগ্রহ সম্পন্ন — ধন্যবাদ!',
  parcelPaid: 'পরিশোধিত',
  parcelPayAtCounter: 'কাউন্টারে পেমেন্ট করুন',
  orderAnotherParcel: 'আরেকটি পার্সেল অর্ডার করুন',
  lastParcelLink: (no) => `পার্সেল #${no} দেখুন`,
  parcelNotFound: 'পার্সেলটি খুঁজে পাওয়া যায়নি',
  parcelNotFoundHint: 'নতুন অর্ডার করতে কাউন্টারের টেকঅ্যাওয়ে QR স্ক্যান করুন।',
  parcelRefreshHint: 'স্বয়ংক্রিয়ভাবে আপডেট হয়।',
  visitLockedSettledTitle: 'আপনার বিল পরিশোধ হয়েছে। ধন্যবাদ!',
  visitLockedSettledBody:
    'রেস্টুরেন্ট ছেড়ে যাওয়ার পর ভুল অর্ডার এড়াতে এই ভিজিটের অর্ডার বন্ধ করা হয়েছে। নতুন অর্ডার করতে টেবিলের QR কোড আবার স্ক্যান করুন।',
  visitLockedClosedTitle: 'এই টেবিলের ভিজিট শেষ হয়েছে',
  visitLockedIdleTitle: 'নিষ্ক্রিয় থাকার কারণে অর্ডার বন্ধ আছে',
  visitLockedIdleBody:
    'কিছুক্ষণ কোনো অর্ডার না থাকায় এটি লক করা হয়েছে। চালিয়ে যেতে টেবিলের QR কোড স্ক্যান করুন অথবা ওয়েটারকে বলুন।',
  scanQrToUnlock: 'আবার অর্ডার করতে টেবিল QR স্ক্যান করুন',
  scanQrContinue: 'চালিয়ে যেতে টেবিল QR স্ক্যান করুন',
  scanQrModalTitle: 'টেবিল QR কোড স্ক্যান করুন',
  scanQrHint: 'আপনার ক্যামেরা টেবিলের QR কার্ডের দিকে ধরুন।',
  scanQrReading: 'টেবিলের QR কোড খোঁজা হচ্ছে…',
  scanQrUnlocking: 'টেবিল আনলক করা হচ্ছে…',
  scanQrInvalid: 'এটি Servdeck টেবিলের QR কোড নয়। টেবিলের স্টিকারে ধরুন।',
  scanQrInactive: 'এই টেবিলের QR কোডটি এখন চালু নেই। একজন কর্মীকে বলুন।',
  scanQrCameraDenied: 'QR স্ক্যান করতে ক্যামেরার অনুমতি দিন অথবা ওয়েটারকে সাহায্য করতে বলুন।',
  scanQrNoCamera: 'এই ব্রাউজারে ক্যামেরা স্ক্যান করা যাচ্ছে না। অনুগ্রহ করে একজন কর্মীকে বলুন।',
  scanQrFailed: 'এখনই আনলক করা যায়নি। আবার চেষ্টা করুন।',
  orderLocked: 'এই ভিজিটের অর্ডার লক করা হয়েছে। নতুন অর্ডার করতে টেবিল QR স্ক্যান করুন।',
  helpLocked: 'এই ভিজিটটি লক করা আছে। টেবিলের QR স্ক্যান করুন অথবা কর্মীকে বলুন।',
}

export const dictionaries: Record<Lang, Dictionary> = { en, bn }
