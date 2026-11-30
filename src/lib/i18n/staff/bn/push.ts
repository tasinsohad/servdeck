import type { StaffText } from '../en'

export const push: StaffText['push'] = {
  helpTitle: (table, what) => `টেবিল ${table}: ${what}`,
  helpBody: 'ডাকের তালিকা খুলতে ট্যাপ করুন।',
  escalationTitle: (table) => `এখনও অপেক্ষায়: টেবিল ${table}`,
  escalationBody: (what, minutes) => `${what} · ${minutes} মিনিট ধরে কেউ নেয়নি`,
  readyTitle: (table) => `রেডি: টেবিল ${table}`,
  readyBody: (orderNo, round) => `অর্ডার ${orderNo} · রাউন্ড ${round} সার্ভ করার জন্য রেডি।`,
  pendingTitle: (table) => `নতুন টেবিল: ${table}`,
  parcelReadyTitle: (no) => `রেডি: পার্সেল #${no}`,
  parcelPendingTitle: (no) => `নতুন পার্সেল: #${no}`,
  pendingBody: (orderNo, round) => `অর্ডার ${orderNo} · রাউন্ড ${round} আপনার নিশ্চিতকরণের অপেক্ষায়।`,
}
