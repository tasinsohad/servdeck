import type { StaffText } from '../en'

export const tickets: StaffText['tickets'] = {
  printTicket: 'টিকেট প্রিন্ট করুন',
  printTicketFor: (orderNo) => `টিকেট ${orderNo} প্রিন্ট করুন`,
  printing: 'প্রিন্ট হচ্ছে…',
  takeaway: 'টেকঅ্যাওয়ে',
  parcelTicketLabel: (name, round) => `${name}, রাউন্ড ${round}`,
  newParcelTitle: (name) => `নতুন অর্ডার: ${name}`,
  placedBy: (name) => `অর্ডার নিয়েছেন ${name}`,
  placedByGuest: 'গ্রাহকের অর্ডার',
  stationTitle: 'কিচেন টিকেট',
  stationToggle: 'এই ডিভাইস কিচেন টিকেট প্রিন্ট করবে',
  stationHint:
    'কয়েকটি স্টেশন থাকলেও প্রতিটি নতুন অর্ডার একবারই প্রিন্ট হয়। ডিভাইস অফলাইনে থাকার সময় যেসব অর্ডার এসেছে, ফিরে এলে সেগুলো প্রিন্ট হবে (গত 30 মিনিটের)।',
  stationOn: 'এই ডিভাইসে নতুন অর্ডার প্রিন্ট হচ্ছে',
  printWith: 'যেভাবে প্রিন্ট হবে',
  bluetoothPrinter: (name) => `ব্লুটুথ প্রিন্টার: ${name}`,
  bluetoothNone: 'ব্লুটুথ প্রিন্টার (এই ডিভাইসে কোনোটি যুক্ত নেই)',
  browserPrint: 'ব্রাউজার প্রিন্ট',
  browserPrintHint:
    'পিসিতে ডায়ালগ ছাড়া প্রিন্ট করতে Chrome কিয়স্ক-প্রিন্টিং মোডে চালু করুন। ফোনে প্রতিটি টিকেটের জন্য প্রিন্ট ডায়ালগ খুলবে।',
  couldNotPrint: (orderNo) => `টিকেট ${orderNo} প্রিন্ট করা যায়নি`,
  printAgain: 'আবার প্রিন্ট করুন',
  dismiss: 'বাদ দিন',
  ticketTable: (label) => `টেবিল ${label}`,
  ticketParcel: (no) => `পার্সেল #${no}`,
  ticketBanner: '*** টেকঅ্যাওয়ে ***',
  ticketOrder: (orderNo) => `অর্ডার ${orderNo}`,
  ticketByGuest: 'গ্রাহকের অর্ডার',
  ticketBy: (name) => `অর্ডার নিয়েছেন ${name}`,
  ticketNote: (note) => `নোট: ${note}`,
}
