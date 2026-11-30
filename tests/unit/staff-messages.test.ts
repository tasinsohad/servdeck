import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { LABELS, translateMessage } from '@/lib/i18n/staff/messages'
import { IMAGE_ERRORS } from '@/lib/images'
import { GENERIC_ERROR } from '@/lib/actions'
import {
  aiImportLimitMessage,
  limitMessage,
  storageFullMessage,
} from '@/lib/limits'
import {
  addedMessage,
  fixLinesMessage,
} from '@/lib/menu-import/status'
import { tooManyDishesMessage } from '@/lib/menu-import/apply'
import { alreadyPaidMessage, paymentsDontMatchMessage, trxUsedMessage } from '@/lib/bill/errors'

describe('translateMessage', () => {
  it('translates known messages and leaves English alone', () => {
    expect(translateMessage('bn', 'Photo saved')).toBe('ছবি সেভ হয়েছে')
    expect(translateMessage('en', 'Photo saved')).toBe('Photo saved')
  })
  it('keeps an unknown message in English rather than failing', () => {
    expect(translateMessage('bn', 'Something brand new')).toBe('Something brand new')
  })
  it('translates messages with values through patterns', () => {
    expect(translateMessage('bn', 'Option group 1, option 2: Enter an extra price like 0, 20 or 20.50')).toBe(
      'অপশন গ্রুপ 1, অপশন 2: বাড়তি দাম লিখুন, যেমন 0, 20 বা 20.50',
    )
    expect(translateMessage('bn', 'Added 4 dishes to your menu.')).toBe('মেনুতে 4টি খাবার যোগ হয়েছে।')
  })
  it('does not mistake object property names for messages', () => {
    expect(translateMessage('bn', 'constructor')).toBe('constructor')
    expect(translateMessage('bn', 'toString')).toBe('toString')
  })
  it('covers the shared message constants', () => {
    for (const text of [...Object.values(IMAGE_ERRORS), GENERIC_ERROR]) {
      expect(translateMessage('bn', text), text).not.toBe(text)
    }
  })
})

describe('messages built from templates read right in Bangla', () => {
  const bn = (text: string) => translateMessage('bn', text)
  const cases: [string, string][] = [
    [limitMessage({ message: 'limit_tables', details: '5' })!, 'আপনার প্ল্যানে সর্বোচ্চ 5টি সক্রিয় টেবিল রাখা যায়। যে টেবিল আর ব্যবহার করেন না সেটি বন্ধ করুন, অথবা আরও পেতে Servdeck সাপোর্টের সাথে যোগাযোগ করুন।'],
    [limitMessage({ message: 'limit_tables', details: '1' })!, 'আপনার প্ল্যানে সর্বোচ্চ 1টি সক্রিয় টেবিল রাখা যায়। যে টেবিল আর ব্যবহার করেন না সেটি বন্ধ করুন, অথবা আরও পেতে Servdeck সাপোর্টের সাথে যোগাযোগ করুন।'],
    [limitMessage({ message: 'limit_tables' })!, 'আপনার প্ল্যানে সক্রিয় টেবিলের একটি সীমা আছে। যে টেবিল আর ব্যবহার করেন না সেটি বন্ধ করুন, অথবা আরও পেতে Servdeck সাপোর্টের সাথে যোগাযোগ করুন।'],
    [limitMessage({ message: 'limit_staff', details: '3' })!, 'আপনার প্ল্যানে সর্বোচ্চ 3টি সক্রিয় স্টাফ অ্যাকাউন্ট রাখা যায়। যিনি চলে গেছেন তাঁকে নিষ্ক্রিয় করুন, অথবা আরও পেতে Servdeck সাপোর্টের সাথে যোগাযোগ করুন।'],
    [limitMessage({ message: 'limit_dishes', details: '1' })!, 'আপনার প্ল্যানে সর্বোচ্চ 1টি খাবার রাখা যায়। যে খাবার আর পরিবেশন করেন না সেগুলো মুছে ফেলুন, অথবা আরও পেতে Servdeck সাপোর্টের সাথে যোগাযোগ করুন।'],
    [limitMessage({ message: 'limit_dishes', details: '80' })!, 'আপনার প্ল্যানে সর্বোচ্চ 80টি খাবার রাখা যায়। যে খাবার আর পরিবেশন করেন না সেগুলো মুছে ফেলুন, অথবা আরও পেতে Servdeck সাপোর্টের সাথে যোগাযোগ করুন।'],
    [aiImportLimitMessage(1), 'আপনার প্ল্যানে মাসে 1টি AI মেনু ইমপোর্ট করা যায়, এবং এই মাসের ইমপোর্ট শেষ হয়ে গেছে। নিজে খাবার যোগ করুন, অথবা আরও পেতে Servdeck সাপোর্টের সাথে যোগাযোগ করুন।'],
    [aiImportLimitMessage(5), 'আপনার প্ল্যানে মাসে 5টি AI মেনু ইমপোর্ট করা যায়, এবং এই মাসের ইমপোর্ট শেষ হয়ে গেছে। নিজে খাবার যোগ করুন, অথবা আরও পেতে Servdeck সাপোর্টের সাথে যোগাযোগ করুন।'],
    [storageFullMessage(100), 'আপনার প্ল্যানের ছবি রাখার জায়গা (100 MB) ভরে গেছে। যে ছবি আর ব্যবহার করেন না সেগুলো মুছে ফেলুন, অথবা আরও পেতে Servdeck সাপোর্টের সাথে যোগাযোগ করুন।'],
    [fixLinesMessage(1), 'মেনুতে খাবার যোগ করার আগে 1টি লাইন ঠিক করুন।'],
    [fixLinesMessage(4), 'মেনুতে খাবার যোগ করার আগে 4টি লাইন ঠিক করুন।'],
    [addedMessage(1), 'মেনুতে 1টি খাবার যোগ হয়েছে।'],
    [addedMessage(7), 'মেনুতে 7টি খাবার যোগ হয়েছে।'],
    [tooManyDishesMessage(520), 'একটি ইমপোর্টে সর্বোচ্চ 500টি খাবার যোগ করা যায়। 20টি বাদ দিন, অথবা মেনু কয়েক ভাগে ইমপোর্ট করুন।'],
    ['Added 1 table', '1টি টেবিল যোগ হয়েছে'],
    ['Added 3 tables', '3টি টেবিল যোগ হয়েছে'],
    ['Added Chicken Burger', 'Chicken Burger যোগ হয়েছে'],
    ["Added Burger, but the photo didn't upload: Images must be 4 MB or smaller", 'Burger যোগ হয়েছে, কিন্তু ছবি আপলোড হয়নি: ছবি 4 MB বা তার কম হতে হবে'],
    ['Add the photo to Burger', 'Burger-এর ছবি যোগ করুন'],
    ['Add sizes, extras and a photo to Burger', 'Burger-এর সাইজ, এক্সট্রা ও ছবি যোগ করুন'],
    ['Enter a number from 1 to 50', '1 থেকে 50-এর মধ্যে একটি সংখ্যা লিখুন'],
    ['New code made for T4. Print its new QR card: the old one no longer works.', 'T4-এর জন্য নতুন কোড তৈরি হয়েছে। এর নতুন QR কার্ড প্রিন্ট করুন: পুরনোটি আর কাজ করবে না।'],
    ['Account created for Rahim. Give them their mobile number and this temporary password; they will choose their own password when they first log in.', 'Rahim-এর অ্যাকাউন্ট তৈরি হয়েছে। তাঁকে তাঁর মোবাইল নম্বর ও এই অস্থায়ী পাসওয়ার্ড দিন; প্রথমবার লগ ইন করার সময় তিনি নিজের পাসওয়ার্ড বেছে নেবেন।'],
    ['Rahim can log in again.', 'Rahim আবার লগ ইন করতে পারবেন।'],
    ['Rahim can no longer log in.', 'Rahim আর লগ ইন করতে পারবেন না।'],
    ['English name is required', 'ইংরেজি নাম দিতে হবে'],
    ['Group name is too long', 'গ্রুপের নাম অনেক বড়'],
    ['Add at least 2 options, or make the group optional', 'কমপক্ষে 2টি অপশন যোগ করুন, অথবা গ্রুপটি ঐচ্ছিক করুন'],
    ['Option group 2: Add at least one option', 'অপশন গ্রুপ 2: কমপক্ষে একটি অপশন যোগ করুন'],
    ['Add at most 30 options', 'সর্বোচ্চ 30টি অপশন যোগ করা যাবে'],
    ['Add at most 10 option groups', 'সর্বোচ্চ 10টি অপশন গ্রুপ যোগ করা যাবে'],
    ['Keep the reason to 140 characters', 'কারণ সর্বোচ্চ 140 অক্ষরের মধ্যে রাখুন'],
    ['Enter the price of Burger', 'Burger-এর দাম লিখুন'],
    ['Enter the price of this dish', 'এই খাবারের দাম লিখুন'],
    ['Check the price of Fries', 'Fries-এর দাম দেখে নিন'],
    ['Burger needs at least 3 options, or a lower minimum', 'Burger-এ কমপক্ষে 3টি অপশন লাগবে, অথবা সর্বনিম্ন সংখ্যা কমান'],
    ['Added Something Unlisted', 'Something Unlisted যোগ হয়েছে'],
    ['Pick where to add Starters', 'Starters কোথায় যোগ হবে তা বেছে নিন'],
    [paymentsDontMatchMessage(37000), 'পেমেন্টের যোগফল ৳ 370 হতে হবে'],
    [paymentsDontMatchMessage(37050), 'পেমেন্টের যোগফল ৳ 370.50 হতে হবে'],
    [alreadyPaidMessage('12'), 'বিল #12 হিসেবে আগেই পরিশোধ করা হয়েছে'],
    [trxUsedMessage('3'), 'এই ট্রানজ্যাকশন আইডি বিল #3-এ আগেই ব্যবহার করা হয়েছে'],
  ]
  it.each(cases)('%s', (english, expected) => {
    expect(bn(english)).toBe(expected)
  })
})

// Every English message a staff action can return. Files: staff actions and the shared libraries they use.
const SOURCES = [
  'src/app/app',
  'src/app/login/actions.ts',
  'src/app/signup/actions.ts',
  'src/app/auth/recovery/actions.ts',
  'src/lib/actions.ts',
  'src/lib/forms.ts',
  'src/lib/images.ts',
  'src/lib/limits.ts',
  'src/lib/validation.ts',
  'src/lib/bill/schemas.ts',
  'src/lib/bill/errors.ts',
  'src/lib/menu/schemas.ts',
  'src/lib/menu-import/status.ts',
  'src/lib/orders/schemas.ts',
  'src/lib/menu-import/apply.ts',
  'src/lib/orders/errors.ts',
  'src/lib/orders/staff-order.ts',
  'src/lib/help/errors.ts',
  'src/lib/staff/accounts.ts',
  'src/lib/tables.ts',
  'src/lib/qr/style.ts',
  'src/lib/storage.ts',
]

function files(path: string): string[] {
  if (statSync(path).isFile()) return [path]
  return readdirSync(path).flatMap((name) => files(join(path, name))).filter((file) => /actions\.ts$/.test(file))
}

// A string in single or double quotes: group 1 or group 2.
const Q = String.raw`(?:'([^'\n]+)'|"([^"\n]+)")`
const LITERALS = [
  new RegExp(String.raw`\b(?:error|message):\s*` + Q, 'g'),
  new RegExp(String.raw`^(?:export )?const [A-Za-z_]+\s*=\s*\n?\s*` + Q, 'gm'),
  new RegExp(String.raw`\.(?:min|max|regex|length|email|refine|int|uuid)\([^'"\n]*` + Q + String.raw`\)`, 'g'),
  new RegExp(String.raw`z\.(?:email|uuid)\(` + Q + String.raw`\)`, 'g'),
  new RegExp(String.raw`^\s+[A-Za-z_]+:\s*` + Q + String.raw`,?\s*$`, 'gm'),
  new RegExp(String.raw`\?\s*` + Q + String.raw`\s*(?::|$)`, 'gm'),
  new RegExp(String.raw`\breturn\s+` + Q, 'g'),
]

// CSS class lists ('bg-blue-50 text-blue-700') are not messages: every token is a hyphenated or variant-prefixed utility.
export function isClassList(text: string): boolean {
  return text.split(/\s+/).every((token) => /^[a-z0-9:/\[\]().%-]+$/.test(token) && /[-:]/.test(token))
}

function messagesIn(file: string): string[] {
  const source = readFileSync(file, 'utf8')
  return LITERALS.flatMap((re) => [...source.matchAll(re)].map((match) => match[1] ?? match[2]))
    .filter((text) => /[a-z]{2,}/.test(text) && /\s/.test(text) && !isClassList(text))
}

describe('class lists are not messages', () => {
  it('skips Tailwind class strings but not sentences', () => {
    expect(isClassList('bg-blue-50 text-blue-700')).toBe(true)
    expect(isClassList('hover:bg-mist sm:p-4')).toBe(true)
    expect(isClassList('no row updated')).toBe(false)
    expect(isClassList('Choose at most 5 photos')).toBe(false)
  })
})

describe('every staff-facing server message has Bangla', () => {
  // Not shown to staff: logged internally, or a piece of a template covered by the builder cases above.
  const NOT_SHOWN = new Set(['no row updated', 'upload rate limit', 'storage quota reached', '1 dish is'])
  const all = [...new Set(SOURCES.flatMap((source) => files(source)).flatMap(messagesIn))].filter(
    (text) => !NOT_SHOWN.has(text),
  )
  it('names every field in "<field> is required" and "<field> is too long" in Bangla', () => {
    // The schemas build these messages from a label: name('Table label', 30), required('Group name', 60), ...
    const labels = ['src/lib/validation.ts', 'src/lib/menu/schemas.ts'].flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/\b(?:name|required|optional)\('([^']+)', \d+\)/g)].map((match) => match[1]),
    )
    expect(labels.length).toBeGreaterThan(10)
    for (const label of labels) expect(Object.hasOwn(LABELS, label), label).toBe(true)
  })
  it('found the messages', () => {
    expect(all.length).toBeGreaterThan(50)
  })
  it.each(all.map((text) => [text]))('%s', (text) => {
    expect(translateMessage('bn', text)).not.toBe(text)
  })
})
