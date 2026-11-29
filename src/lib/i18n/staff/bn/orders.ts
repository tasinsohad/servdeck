import type { StaffText } from '../en'

export const orders: StaffText['orders'] = {
  note: (note) => `নোট: ${note}`,
  reject: 'ফিরিয়ে দিন',
  rejectOrder: 'অর্ডার ফিরিয়ে দিন',
  reason: 'কারণ',
  confirmRejection: 'ফিরিয়ে দেওয়া নিশ্চিত করুন',
  quickReasons: ['খাবার শেষ', 'কিচেন বন্ধ হচ্ছে', 'একই অর্ডার দুইবার'],
  status: {
    pending_confirm: 'নিশ্চিতকরণের অপেক্ষায়',
    placed: 'নতুন',
    accepted: 'তৈরি হচ্ছে',
    ready: 'রেডি',
    served: 'সার্ভ করা হয়েছে',
    rejected: 'ফিরিয়ে দেওয়া হয়েছে',
  },
}
