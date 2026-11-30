import type { StaffText } from '../en'

export const subscription: StaffText['subscription'] = {
  bannerLabel: 'সাবস্ক্রিপশন বিজ্ঞপ্তি',
  viewSubscription: 'নবায়নের তথ্য দেখুন',
  endingSoonBanner: (date, daysLeft, isTrial) =>
    `${isTrial ? 'আপনার সার্ভডেক ট্রায়াল' : 'আপনার সার্ভডেক সাবস্ক্রিপশন'} ${date} তারিখে শেষ হবে (${daysLeft === 0 ? 'আজই শেষ' : `${daysLeft} দিন বাকি`})।`,
  graceBanner: (pauseDate, isManager) =>
    isManager
      ? `আপনার সার্ভডেক সাবস্ক্রিপশনের মেয়াদ শেষ হয়েছে। নবায়ন না করলে ${pauseDate} তারিখ থেকে অর্ডার নেওয়া বন্ধ হবে।`
      : `রেস্তোরাঁর সার্ভডেক সাবস্ক্রিপশনের মেয়াদ শেষ হয়েছে। ${pauseDate} তারিখ থেকে অর্ডার বন্ধ হবে — ম্যানেজারকে জানান।`,
  pausedBanner: (isManager) =>
    isManager
      ? 'সাবস্ক্রিপশনের মেয়াদ শেষ হওয়ায় অর্ডার নেওয়া বন্ধ আছে। চালু করতে অনুগ্রহ করে নবায়ন করুন।'
      : 'সাবস্ক্রিপশনের মেয়াদ শেষ হওয়ায় অর্ডার নেওয়া বন্ধ আছে। নবায়নের জন্য ম্যানেজারকে জানান।',
  settingsCardTitle: 'সাবস্ক্রিপশন',
  settingsCardHint: 'আপনার প্ল্যান, মেয়াদ, পেমেন্ট ও নবায়নের তথ্য।',
  viewPlan: 'সাবস্ক্রিপশন ও বিল দেখুন',
  eyebrow: 'সেটিংস · সাবস্ক্রিপশন',
  title: 'সাবস্ক্রিপশন',
  description: 'আপনার বর্তমান সার্ভডেক প্ল্যান, মেয়াদ, পেমেন্ট ও নবায়নের বিস্তারিত।',
  backToSettings: 'সেটিংসে ফিরুন',
  currentPlan: 'বর্তমান প্ল্যান',
  state: 'অবস্থা',
  endsOn: 'শেষ হবে',
  noPeriod: 'কোনো সক্রিয় মেয়াদ নেই',
  renewTitle: 'নবায়ন করবেন যেভাবে',
  renewHint: 'প্ল্যান নবায়ন বা বাড়াতে সার্ভডেকের সাথে যোগাযোগ করুন। নিশ্চিত হলেই চালু হয়ে যাবে।',
  phone: 'ফোন',
  whatsapp: 'হোয়াটসঅ্যাপ',
  bkash: 'বিকাশ',
  noContact: 'নবায়ন করতে সার্ভডেক প্রতিনিধির সাথে যোগাযোগ করুন।',
  periodsTitle: 'সাবস্ক্রিপশনের মেয়াদ',
  noPeriods: 'এখনো কোনো মেয়াদ নেই।',
  colPeriod: 'মেয়াদ',
  colPlan: 'প্ল্যান',
  colKind: 'ধরন',
  colMonthly: 'মাসিক মূল্য',
  paymentsTitle: 'পেমেন্ট',
  noPayments: 'এখনো কোনো পেমেন্ট নেই।',
  colDate: 'তারিখ',
  colMethod: 'মাধ্যম',
  colReference: 'রেফারেন্স',
  colAmount: 'পরিমাণ',
  readOnlyNote: 'পেমেন্ট নিশ্চিত হলে সার্ভডেক থেকে প্ল্যান ও পেমেন্ট আপডেট করা হয়।',
  plans: {
    trial: 'ট্রায়াল',
    starter: 'স্টার্টার',
    standard: 'স্ট্যান্ডার্ড',
    pro: 'প্রো',
    custom: 'কাস্টম',
    free: 'ফ্রি',
  },
  kinds: {
    trial: 'ট্রায়াল',
    paid: 'পরিশোধিত',
    complimentary: 'বিনামূল্যে',
  },
  phases: {
    active: 'সক্রিয়',
    ending_soon: 'শীঘ্রই শেষ হবে',
    grace: 'অতিরিক্ত সময়',
    paused: 'বন্ধ আছে',
    none: 'কোনো মেয়াদ নেই',
  },
  methods: {
    cash: 'নগদ',
    bkash: 'বিকাশ',
    nagad: 'নগদ অ্যাপ',
    rocket: 'রকেট',
    bank_transfer: 'ব্যাংক ট্রান্সফার',
    card: 'কার্ড',
    other: 'অন্যান্য',
  },
}
