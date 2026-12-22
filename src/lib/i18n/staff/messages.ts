import type { Lang } from '@/lib/i18n'

// Server actions return English messages (many come from shared schemas and constants). Staff screens show them in
// the staff member's language through this table, at the point of display (FormMessage, useMessage). A message with
// no entry stays English. tests/unit/staff-messages.test.ts finds every message staff actions can return and fails
// on any without a Bangla entry or pattern.

const BN: Record<string, string> = {
  // Generic and validation
  'Something went wrong. Please try again.': 'কিছু একটা ভুল হয়েছে। আবার চেষ্টা করুন।',
  'Invalid input': 'সঠিক তথ্য দিন',
  'Enter a valid email': 'সঠিক ইমেইল লিখুন',
  'Password must be at least 8 characters': 'পাসওয়ার্ড কমপক্ষে 8 অক্ষরের হতে হবে',
  'Passwords do not match': 'পাসওয়ার্ড দুটি মেলেনি',
  'Enter your email or mobile number': 'আপনার ইমেইল বা মোবাইল নম্বর লিখুন',
  'Enter your password': 'আপনার পাসওয়ার্ড লিখুন',
  'Pick a role': 'একটি রোল বেছে নিন',
  'Enter a Bangladeshi mobile number like 01712-345678': 'বাংলাদেশি মোবাইল নম্বর লিখুন, যেমন 01712-345678',
  'Wait time must be 1–180 whole minutes': 'অপেক্ষার সময় 1 থেকে 180 মিনিটের মধ্যে পূর্ণ সংখ্যা হতে হবে',
  'Idle lock time must be Off or 15–480 whole minutes':
    'নিষ্ক্রিয় অটো-লক সময় বন্ধ অথবা 15 থেকে 480 মিনিটের মধ্যে পূর্ণ সংখ্যা হতে হবে',
  'Enter a reason': 'একটি কারণ লিখুন',
  'Enter a reason of up to 140 characters': 'সর্বোচ্চ 140 অক্ষরে একটি কারণ লিখুন',
  'This email can\'t be used to sign up': 'এই ইমেইল দিয়ে সাইন আপ করা যাবে না',

  // Images and photos
  'Choose an image to upload': 'আপলোড করার জন্য একটি ছবি বেছে নিন',
  'Images must be 4 MB or smaller': 'ছবি 4 MB বা তার কম হতে হবে',
  'Upload a JPEG, PNG or WebP image': 'JPEG, PNG বা WebP ছবি দিন',
  'Photo saved': 'ছবি সেভ হয়েছে',
  'Photo removed': 'ছবি মুছে ফেলা হয়েছে',
  'Logo saved': 'লোগো সেভ হয়েছে',
  'Logo removed': 'লোগো মুছে ফেলা হয়েছে',
  'Too many photo uploads in a short time. Wait a few minutes and try again.':
    'অল্প সময়ে অনেক ছবি আপলোড করা হয়েছে। কয়েক মিনিট অপেক্ষা করে আবার চেষ্টা করুন।',

  // Menu: categories, dishes, option groups, options
  'Category saved': 'ক্যাটাগরি সেভ হয়েছে',
  'Category not found': 'ক্যাটাগরি খুঁজে পাওয়া যায়নি',
  'Pick a category': 'একটি ক্যাটাগরি বেছে নিন',
  'Move or delete its dishes first': 'আগে এর খাবারগুলো সরান বা মুছে ফেলুন',
  'Dish saved': 'খাবার সেভ হয়েছে',
  'Dish not found': 'খাবার খুঁজে পাওয়া যায়নি',
  'Dish not found. It may have been deleted.': 'খাবার খুঁজে পাওয়া যায়নি। হয়তো এটি মুছে ফেলা হয়েছে।',
  'Enter a price like 250 or 250.50': 'দাম লিখুন, যেমন 250 বা 250.50',
  'Enter an extra price like 0, 20 or 20.50': 'বাড়তি দাম লিখুন, যেমন 0, 20 বা 20.50',
  'Option group not found': 'অপশন গ্রুপ খুঁজে পাওয়া যায়নি',
  'Group saved': 'গ্রুপ সেভ হয়েছে',
  'Group deleted': 'গ্রুপ মুছে ফেলা হয়েছে',
  'Option not found': 'অপশন খুঁজে পাওয়া যায়নি',
  'Option saved': 'অপশন সেভ হয়েছে',
  'Option deleted': 'অপশন মুছে ফেলা হয়েছে',
  'Add at least one option': 'কমপক্ষে একটি অপশন যোগ করুন',
  'Minimum choices must be 0–20': 'সর্বনিম্ন বাছাই 0 থেকে 20-এর মধ্যে হতে হবে',
  'Maximum choices must be 1–20': 'সর্বোচ্চ বাছাই 1 থেকে 20-এর মধ্যে হতে হবে',
  "Minimum choices can't be more than maximum": 'সর্বনিম্ন বাছাই সর্বোচ্চের বেশি হতে পারবে না',
  'The sizes and extras could not be read. Reload the page and try again':
    'সাইজ ও এক্সট্রা পড়া যায়নি। পেজটি রিলোড করে আবার চেষ্টা করুন',

  // Kitchen, orders, tables, help calls
  'Choose sold out or back in stock': 'শেষ, নাকি আবার পাওয়া যাচ্ছে, তা বেছে নিন',
  'Order not found. It may have been removed.': 'অর্ডার খুঁজে পাওয়া যায়নি। হয়তো এটি সরিয়ে ফেলা হয়েছে।',
  'Table not found. It may already be closed.': 'টেবিল খুঁজে পাওয়া যায়নি। হয়তো এটি আগেই বন্ধ হয়ে গেছে।',
  'Table not found': 'টেবিল খুঁজে পাওয়া যায়নি',
  // QR design (part 10)
  'QR design saved': 'QR ডিজাইন সেভ হয়েছে',
  'QR design reset to the Servdeck default': 'QR ডিজাইন Servdeck-এর আগের ডিজাইনে ফিরেছে',
  'This design is too large to save': 'ডিজাইনটি সেভ করার জন্য অনেক বড়',
  'Enter colours like #1A2B3C': 'রং লিখুন এভাবে: #1A2B3C',
  'Phones may not read this code; choose a darker colour': 'ফোন এই কোড পড়তে না-ও পারে; আরও গাঢ় রং বেছে নিন',
  'Choose a white or light background': 'সাদা বা হালকা পটভূমি বেছে নিন',
  'Keep the headline under 60 characters': 'শিরোনাম 60 অক্ষরের মধ্যে রাখুন',
  'Enter a headline or choose another option': 'একটি শিরোনাম লিখুন অথবা অন্য অপশন বেছে নিন',
  'Keep each line under 80 characters': 'প্রতিটি লাইন 80 অক্ষরের মধ্যে রাখুন',
  'Your plan keeps “Powered by Servdeck” on the cards': 'আপনার প্ল্যানে কার্ডে “Powered by Servdeck” থাকে',
  'Takeaway QR not found': 'টেকঅ্যাওয়ে QR খুঁজে পাওয়া যায়নি',
  'Another table already uses that label': 'অন্য একটি টেবিলে এই নামটি আগেই ব্যবহার করা হয়েছে',
  'Your role can\'t do that.': 'আপনার রোলে এটি করার অনুমতি নেই।',
  "This restaurant's account is suspended. Ask the owner to contact Servdeck support.":
    'এই রেস্টুরেন্টের অ্যাকাউন্ট স্থগিত করা হয়েছে। মালিককে Servdeck সাপোর্টের সাথে যোগাযোগ করতে বলুন।',
  'Someone already updated this order. The board now shows its latest state.':
    'অন্য কেউ আগেই এই অর্ডার আপডেট করেছেন। বোর্ডে এখন সর্বশেষ অবস্থা দেখানো হচ্ছে।',
  'This table is already closed.': 'এই টেবিল আগেই বন্ধ হয়ে গেছে।',
  'Serve or reject every order before closing the table.':
    'টেবিল বন্ধ করার আগে প্রতিটি অর্ডার সার্ভ করুন বা ফিরিয়ে দিন।',
  'Nothing to pay at this table. Use "Close without payment".':
    'এই টেবিলে পরিশোধের কিছু নেই। "পেমেন্ট ছাড়া বন্ধ করুন" ব্যবহার করুন।',
  'This table has orders to pay. Use "Take payment".':
    'এই টেবিলে পরিশোধের মতো অর্ডার আছে। "পেমেন্ট নিন" ব্যবহার করুন।',
  'Call not found. It may already be finished.': 'ডাক খুঁজে পাওয়া যায়নি। হয়তো এটি আগেই শেষ হয়ে গেছে।',
  'This call was already taken or finished.': 'এই ডাক আগেই নেওয়া হয়েছে বা শেষ হয়ে গেছে।',
  'Tap "I\'m on it" before marking the call done.': 'ডাক শেষ করার আগে "আমি দেখছি" চাপুন।',
  'Only the waiter on this call or a manager can mark it done.':
    'শুধু এই ডাকের ওয়েটার বা ম্যানেজার এটি শেষ করতে পারবেন।',
  'This call is already finished.': 'এই ডাক আগেই শেষ হয়ে গেছে।',
  'Choose on shift or off shift.': 'ডিউটিতে আছেন নাকি নেই, তা বেছে নিন।',
  "Enter the customer's name (up to 60 characters)": 'গ্রাহকের নাম লিখুন (সর্বোচ্চ 60 অক্ষর)',
  'Enter a phone number of 6 to 20 digits, or leave it empty': '6 থেকে 20 অঙ্কের ফোন নম্বর লিখুন, অথবা খালি রাখুন',
  'Enter a pickup time like 18:30, or leave it empty': 'নেওয়ার সময় লিখুন, যেমন 18:30, অথবা খালি রাখুন',
  'Ordering is paused right now.': 'এখন অর্ডার নেওয়া বন্ধ আছে।',
  "Some dishes can't be ordered. Remove them and try again.": 'কিছু খাবার অর্ডার করা যাচ্ছে না। সেগুলো সরিয়ে আবার চেষ্টা করুন।',
  'This table is turned off. Turn it on in Tables to take its orders.':
    'এই টেবিলটি বন্ধ করা আছে। অর্ডার নিতে টেবিল পেজ থেকে এটি চালু করুন।',
  'This is not a takeaway parcel.': 'এটি টেকঅ্যাওয়ে পার্সেল নয়।',
  'Hand it over once every round is ready.': 'প্রতিটি রাউন্ড রেডি হলে তারপর হাতে দিন।',
  "This parcel is already paid, so its rounds can't be rejected.":
    'এই পার্সেলের পেমেন্ট আগেই হয়ে গেছে, তাই এর রাউন্ড ফিরিয়ে দেওয়া যাবে না।',
  'Only a manager can close a parcel without payment': 'শুধু একজন ম্যানেজার পেমেন্ট ছাড়া পার্সেল বন্ধ করতে পারেন',
  'New takeaway code made. Print the new Takeaway QR card: the old one no longer works.':
    'নতুন টেকঅ্যাওয়ে কোড তৈরি হয়েছে। নতুন টেকঅ্যাওয়ে QR কার্ড প্রিন্ট করুন: পুরনোটি আর কাজ করবে না।',

  // Notifications
  'Notifications are on for this phone.': 'এই ফোনে নোটিফিকেশন চালু আছে।',
  'Notifications are off for this phone.': 'এই ফোনে নোটিফিকেশন বন্ধ আছে।',
  'Only the owner can change this password.': 'এই পাসওয়ার্ড শুধু মালিক বদলাতে পারবেন।',
  'Notifications can only be turned on by the restaurant.': 'নোটিফিকেশন শুধু রেস্টুরেন্ট থেকেই চালু করা যায়।',
  'This browser sent notification settings Servdeck cannot use.':
    'এই ব্রাউজার এমন নোটিফিকেশন সেটিংস পাঠিয়েছে যা Servdeck ব্যবহার করতে পারছে না।',
  "This phone's notification settings could not be saved. Try again.":
    'এই ফোনের নোটিফিকেশন সেটিংস সেভ করা যায়নি। আবার চেষ্টা করুন।',

  // Settings
  'Choose English or Bangla': 'English বা বাংলা বেছে নিন',
  'Settings saved': 'সেটিংস সেভ হয়েছে',
  'Shift schedule saved': 'ডিউটি সময়সূচি সেভ হয়েছে',
  'Shift schedule cleared': 'ডিউটি সময়সূচি মুছে ফেলা হয়েছে',
  'Shift status updated': 'ডিউটি অবস্থা আপডেট হয়েছে',
  'Choose both a start time and an end time.': 'শুরু ও শেষ — দুটি সময়ই বেছে নিন।',
  'Enter a valid time in HH:MM format.': 'সঠিক সময় (HH:MM) লিখুন।',
  'Shift start and end times cannot be the same.': 'শুরু এবং শেষের সময় এক হতে পারবে না।',
  'Bill settings saved': 'বিলের সেটিংস সেভ হয়েছে',
  'Enter a rate like 5 or 7.5 (up to 30 %)': 'হার লিখুন, যেমন 5 বা 7.5 (সর্বোচ্চ 30 %)',
  'Keep the address under 160 characters': 'ঠিকানা 160 অক্ষরের মধ্যে রাখুন',
  'Keep the phone number under 40 characters': 'ফোন নম্বর 40 অক্ষরের মধ্যে রাখুন',
  'Keep the BIN under 40 characters': 'BIN 40 অক্ষরের মধ্যে রাখুন',
  'Keep the footer under 120 characters': 'বিলের শেষের বার্তা 120 অক্ষরের মধ্যে রাখুন',
  'Payment method saved': 'পেমেন্ট পদ্ধতি সেভ হয়েছে',
  'Keep at least one payment method on': 'অন্তত একটি পেমেন্ট পদ্ধতি চালু রাখুন',
  'Check the payment method details': 'পেমেন্ট পদ্ধতির তথ্য দেখে নিন',
  'Enter a phone number with digits only (up to 20 characters)': 'শুধু সংখ্যা দিয়ে ফোন নম্বর লিখুন (সর্বোচ্চ 20 অক্ষর)',
  'Language changed': 'ভাষা বদলানো হয়েছে',

  // Take payment (Live tables)
  'Only a manager can give a discount': 'শুধু ম্যানেজার ছাড় দিতে পারবেন',
  'That payment method is turned off': 'এই পেমেন্ট পদ্ধতি বন্ধ আছে',
  'The discount is larger than the bill': 'ছাড় বিলের চেয়ে বেশি হয়ে গেছে',
  'Enter a discount and a reason': 'ছাড় ও একটি কারণ লিখুন',
  'Check the payments and try again': 'পেমেন্টগুলো দেখে আবার চেষ্টা করুন',
  'Enter the transaction ID: 4 to 40 letters, digits or dashes':
    'ট্রানজ্যাকশন আইডি লিখুন: 4 থেকে 40টি অক্ষর, সংখ্যা বা ড্যাশ',
  'The cash received must be at least the amount': 'পাওয়া নগদ টাকা অন্তত পেমেন্টের পরিমাণের সমান হতে হবে',
  'Enter a discount like 10 or 12.5 (up to 100 %)': 'ছাড় লিখুন, যেমন 10 বা 12.5 (সর্বোচ্চ 100 %)',
  'Enter a discount amount like 50 or 50.50': 'ছাড়ের পরিমাণ লিখুন, যেমন 50 বা 50.50',
  'Enter a reason of 3 to 140 characters': '3 থেকে 140 অক্ষরের মধ্যে একটি কারণ লিখুন',
  'Only a manager can close a table that has orders without payment':
    'অর্ডার থাকা টেবিল শুধু ম্যানেজার পেমেন্ট ছাড়া বন্ধ করতে পারবেন',

  // Staff accounts
  'Staff member not found': 'স্টাফ সদস্যকে খুঁজে পাওয়া যায়নি',
  'You cannot reset your own password here': 'এখানে আপনি নিজের পাসওয়ার্ড রিসেট করতে পারবেন না',
  "The restaurant owner's password can't be reset here": 'রেস্টুরেন্টের মালিকের পাসওয়ার্ড এখানে রিসেট করা যায় না',
  'This account signs in with email and manages its own password':
    'এই অ্যাকাউন্ট ইমেইল দিয়ে লগ ইন করে এবং নিজের পাসওয়ার্ড নিজেই সামলায়',
  'Password reset. New temporary password:': 'পাসওয়ার্ড রিসেট হয়েছে। নতুন অস্থায়ী পাসওয়ার্ড:',
  "You can't deactivate your own account": 'আপনি নিজের অ্যাকাউন্ট নিষ্ক্রিয় করতে পারবেন না',
  "The restaurant owner can't be deactivated": 'রেস্টুরেন্টের মালিককে নিষ্ক্রিয় করা যায় না',
  'This number already has a Servdeck account': 'এই নম্বরে আগেই একটি Servdeck অ্যাকাউন্ট আছে',

  // Log in, sign up, password
  'Wrong email or password': 'ইমেইল বা পাসওয়ার্ড ভুল',
  'That email is already registered. Log in instead.': 'এই ইমেইল আগেই নিবন্ধিত। এর বদলে লগ ইন করুন।',
  'Could not create your account. Please try again.': 'আপনার অ্যাকাউন্ট তৈরি করা যায়নি। আবার চেষ্টা করুন।',
  'Check your email to confirm your account, then log in.':
    'অ্যাকাউন্ট নিশ্চিত করতে আপনার ইমেইল দেখুন, তারপর লগ ইন করুন।',
  'Could not create your restaurant. Please try again.': 'আপনার রেস্টুরেন্ট তৈরি করা যায়নি। আবার চেষ্টা করুন।',
  'New restaurant sign-ups are paused right now. Please try again later.':
    'নতুন রেস্টুরেন্টের সাইন আপ এখন বন্ধ আছে। পরে আবার চেষ্টা করুন।',
  'Enter the 6-digit code from your authenticator app to finish.':
    'শেষ করতে আপনার অথেন্টিকেটর অ্যাপের 6 সংখ্যার কোডটি লিখুন।',
  'Enter the 6-digit code from your authenticator app': 'আপনার অথেন্টিকেটর অ্যাপের 6 সংখ্যার কোডটি লিখুন',
  "That code didn't work. Wait for the next code in your app and try again.":
    'কোডটি কাজ করেনি। অ্যাপে পরের কোড আসা পর্যন্ত অপেক্ষা করে আবার চেষ্টা করুন।',
  'Too many attempts. Try again in 15 minutes.': 'অনেকবার চেষ্টা করা হয়েছে। 15 মিনিট পরে আবার চেষ্টা করুন।',
  'Choose a password different from your old one': 'আপনার পুরনো পাসওয়ার্ড থেকে আলাদা একটি পাসওয়ার্ড বেছে নিন',
  'Choose a password different from the temporary one': 'অস্থায়ী পাসওয়ার্ড থেকে আলাদা একটি পাসওয়ার্ড বেছে নিন',
  'Choose a longer, harder-to-guess password': 'আরও লম্বা ও অনুমান করা কঠিন একটি পাসওয়ার্ড বেছে নিন',
  'This link has expired or was already used. Ask for a new password-reset email.':
    'এই লিংকের মেয়াদ শেষ হয়ে গেছে বা এটি আগেই ব্যবহার করা হয়েছে। পাসওয়ার্ড রিসেটের নতুন ইমেইল চান।',

  // Plan limits and ordering lock
  'Servdeck support has paused ordering for this restaurant. Contact support to resume it.':
    'Servdeck সাপোর্ট এই রেস্টুরেন্টের অর্ডার নেওয়া বন্ধ রেখেছে। আবার চালু করতে সাপোর্টের সাথে যোগাযোগ করুন।',

  // Menu import from photos
  'AI menu import is turned off for now. Add dishes by hand, or contact Servdeck support to turn it on.':
    'ছবি থেকে AI মেনু ইমপোর্ট এখন বন্ধ আছে। নিজে খাবার যোগ করুন, অথবা চালু করতে Servdeck সাপোর্টের সাথে যোগাযোগ করুন।',
  "Your plan doesn't include AI menu imports. Contact Servdeck support to add them.":
    'আপনার প্ল্যানে AI মেনু ইমপোর্ট নেই। যোগ করতে Servdeck সাপোর্টের সাথে যোগাযোগ করুন।',
  "This month's AI menu imports are used up. Add dishes by hand, or contact Servdeck support for more.":
    'এই মাসের AI মেনু ইমপোর্ট শেষ হয়ে গেছে। নিজে খাবার যোগ করুন, অথবা আরও পেতে Servdeck সাপোর্টের সাথে যোগাযোগ করুন।',
  'Too many menu photos are waiting. Add or discard the imports you started, or try again in an hour.':
    'অনেক মেনুর ছবি অপেক্ষায় আছে। শুরু করা ইমপোর্টগুলো যোগ করুন বা বাতিল করুন, অথবা এক ঘণ্টা পরে আবার চেষ্টা করুন।',
  "AI import isn't set up yet. Add dishes by hand for now.": 'AI ইমপোর্ট এখনও চালু করা হয়নি। আপাতত নিজে খাবার যোগ করুন।',
  'Choose 1 to 5 photos of your printed menu': 'আপনার ছাপানো মেনুর 1 থেকে 5টি ছবি বেছে নিন',
  'Choose at most 5 photos': 'সর্বোচ্চ 5টি ছবি বেছে নিন',
  'Import not found. It may have been discarded.': 'ইমপোর্ট খুঁজে পাওয়া যায়নি। হয়তো এটি বাতিল করা হয়েছে।',
  'The review could not be read. Reload the page and try again.':
    'রিভিউ পড়া যায়নি। পেজটি রিলোড করে আবার চেষ্টা করুন।',
  "This import's dishes can't be opened. Discard it and import the menu again.":
    'এই ইমপোর্টের খাবারগুলো খোলা যাচ্ছে না। এটি বাতিল করে আবার মেনু ইমপোর্ট করুন।',
  "AI import isn't available right now. Add dishes by hand, or contact Servdeck support.":
    'AI ইমপোর্ট এখন পাওয়া যাচ্ছে না। নিজে খাবার যোগ করুন, অথবা Servdeck সাপোর্টের সাথে যোগাযোগ করুন।',
  "We couldn't open your photos. Upload them again.": 'আপনার ছবিগুলো খোলা যায়নি। আবার আপলোড করুন।',
  "These photos don't look like a menu. Try a clearer photo of the printed menu.":
    'এই ছবিগুলো মেনু বলে মনে হচ্ছে না। ছাপানো মেনুর আরও পরিষ্কার ছবি দিয়ে চেষ্টা করুন।',
  "We couldn't find any dishes in these photos. Try a clearer photo, taken straight on in good light.":
    'এই ছবিগুলোতে কোনো খাবার খুঁজে পাওয়া যায়নি। ভালো আলোয় সোজা করে তোলা আরও পরিষ্কার ছবি দিয়ে চেষ্টা করুন।',
  "We couldn't read this menu. Try a clearer photo of the printed menu, or add dishes by hand.":
    'এই মেনু পড়া যায়নি। ছাপানো মেনুর আরও পরিষ্কার ছবি দিয়ে চেষ্টা করুন, অথবা নিজে খাবার যোগ করুন।',
  'This menu is too long to read in one go. Import fewer photos at a time.':
    'এই মেনু একবারে পড়ার জন্য অনেক বড়। একবারে কম ছবি ইমপোর্ট করুন।',
  'The menu reader is busy right now. Try again in a few minutes. This try does not count toward your monthly imports.':
    'মেনু পড়ার সিস্টেম এখন ব্যস্ত। কয়েক মিনিট পরে আবার চেষ্টা করুন। এই চেষ্টা আপনার মাসিক ইমপোর্টের হিসাবে ধরা হবে না।',
  'Something went wrong while reading your menu. Try again with a clearer photo, or a smaller one.':
    'আপনার মেনু পড়ার সময় কিছু একটা ভুল হয়েছে। আরও পরিষ্কার বা ছোট ছবি দিয়ে আবার চেষ্টা করুন।',
  'Reading your menu took too long. Try again, perhaps with fewer photos.':
    'আপনার মেনু পড়তে অনেক সময় লেগেছে। আবার চেষ্টা করুন, সম্ভব হলে কম ছবি দিয়ে।',
  'A menu import is already running. Wait for it to finish.': 'একটি মেনু ইমপোর্ট আগে থেকেই চলছে। শেষ হওয়া পর্যন্ত অপেক্ষা করুন।',
  'These dishes were already added to your menu.': 'এই খাবারগুলো আগেই আপনার মেনুতে যোগ করা হয়েছে।',
  'This import can no longer be changed.': 'এই ইমপোর্ট আর বদলানো যাবে না।',
  'Some lines are not valid. Check them and try again.': 'কিছু লাইন সঠিক নয়। সেগুলো দেখে আবার চেষ্টা করুন।',
  'Nothing to add: every dish was removed.': 'যোগ করার মতো কিছু নেই: সব খাবার বাদ দেওয়া হয়েছে।',
}

type Pattern = { re: RegExp; bn: (...groups: string[]) => string }

const say = (text: string) => translateMessage('bn', text)

// Names of fields in schema messages ("<label> is required").
export const LABELS: Record<string, string> = {
  'English name': 'ইংরেজি নাম',
  'Bangla name': 'বাংলা নাম',
  'English description': 'ইংরেজি বিবরণ',
  'Bangla description': 'বাংলা বিবরণ',
  'Group name': 'গ্রুপের নাম',
  'Bangla group name': 'গ্রুপের বাংলা নাম',
  'Option name': 'অপশনের নাম',
  'Bangla option name': 'অপশনের বাংলা নাম',
  'Restaurant name': 'রেস্টুরেন্টের নাম',
  'Your name': 'আপনার নাম',
  'Table label': 'টেবিলের নাম',
  Name: 'নাম',
}

// Fallback names the import code uses when a line has no name: plain, "of" and "in" forms.
const THIS: Record<string, [string, string, string]> = {
  'this dish': ['এই খাবার', 'এই খাবারের', 'এই খাবারে'],
  'this option': ['এই অপশন', 'এই অপশনের', 'এই অপশনে'],
  'this category': ['এই ক্যাটাগরি', 'এই ক্যাটাগরির', 'এই ক্যাটাগরিতে'],
  'This group': ['এই গ্রুপ', 'এই গ্রুপের', 'এই গ্রুপে'],
}
const plainName = (name: string) => THIS[name]?.[0] ?? name
const ofName = (name: string) => THIS[name]?.[1] ?? `${name}-এর`
const inName = (name: string) => THIS[name]?.[2] ?? `${name}-এ`

// What a plan limit counts (limitMessage in src/lib/limits.ts), the advice that follows it, and their Bangla.
const LIMIT_KINDS = [
  {
    one: 'active table',
    many: 'active tables',
    fix: 'Turn off a table you no longer use',
    count: (n: string) => `${n}টি সক্রিয় টেবিল`,
    some: 'সক্রিয় টেবিলের একটি সীমা আছে',
    bnFix: 'যে টেবিল আর ব্যবহার করেন না সেটি বন্ধ করুন',
  },
  {
    one: 'active staff account',
    many: 'active staff accounts',
    fix: 'Deactivate someone who has left',
    count: (n: string) => `${n}টি সক্রিয় স্টাফ অ্যাকাউন্ট`,
    some: 'সক্রিয় স্টাফ অ্যাকাউন্টের একটি সীমা আছে',
    bnFix: 'যিনি চলে গেছেন তাঁকে নিষ্ক্রিয় করুন',
  },
  {
    one: 'dish',
    many: 'dishes',
    fix: 'Delete dishes you no longer serve',
    count: (n: string) => `${n}টি খাবার`,
    some: 'খাবারের একটি সীমা আছে',
    bnFix: 'যে খাবার আর পরিবেশন করেন না সেগুলো মুছে ফেলুন',
  },
]

const LIMIT_PATTERNS: Pattern[] = LIMIT_KINDS.map((kind) => ({
  re: new RegExp(
    `^Your plan allows (?:(\\d+) (?:${kind.one}|${kind.many})|only so many ${kind.many})\\. ${kind.fix}, or contact Servdeck support for more\\.$`,
  ),
  bn: (n?: string) =>
    `আপনার প্ল্যানে ${n ? `সর্বোচ্চ ${kind.count(n)} রাখা যায়` : kind.some}। ${kind.bnFix}, অথবা আরও পেতে Servdeck সাপোর্টের সাথে যোগাযোগ করুন।`,
}))

const PATTERNS: Pattern[] = [
  // Option groups built on the Add dish form: "Option group 1, option 2: <message>"
  {
    re: /^Option group (\d+), option (\d+): (.+)$/,
    bn: (group, option, rest) => `অপশন গ্রুপ ${group}, অপশন ${option}: ${say(rest)}`,
  },
  { re: /^Option group (\d+): (.+)$/, bn: (group, rest) => `অপশন গ্রুপ ${group}: ${say(rest)}` },
  { re: /^Add at least (\d+) options, or make the group optional$/, bn: (n) => `কমপক্ষে ${n}টি অপশন যোগ করুন, অথবা গ্রুপটি ঐচ্ছিক করুন` },
  { re: /^Add at most (\d+) options$/, bn: (n) => `সর্বোচ্চ ${n}টি অপশন যোগ করা যাবে` },
  { re: /^Add at most (\d+) option groups$/, bn: (n) => `সর্বোচ্চ ${n}টি অপশন গ্রুপ যোগ করা যাবে` },
  { re: /^Keep the reason to (\d+) characters$/, bn: (n) => `কারণ সর্বোচ্চ ${n} অক্ষরের মধ্যে রাখুন` },
  { re: /^(.+) is required$/, bn: (label) => `${LABELS[label] ?? label} দিতে হবে` },
  { re: /^(.+) is too long$/, bn: (label) => `${LABELS[label] ?? label} অনেক বড়` },

  // Menu
  { re: /^Added (\d+) dish(?:es)? to your menu\.$/, bn: (n) => `মেনুতে ${n}টি খাবার যোগ হয়েছে।` },
  { re: /^Added (\d+) tables?$/, bn: (n) => `${n}টি টেবিল যোগ হয়েছে` },
  {
    re: /^Added (.+), but the photo didn't upload: (.+)$/,
    bn: (name, problem) => `${name} যোগ হয়েছে, কিন্তু ছবি আপলোড হয়নি: ${say(problem)}`,
  },
  { re: /^Add the photo to (.+)$/, bn: (name) => `${name}-এর ছবি যোগ করুন` },
  { re: /^Add sizes, extras and a photo to (.+)$/, bn: (name) => `${name}-এর সাইজ, এক্সট্রা ও ছবি যোগ করুন` },

  // Tables
  { re: /^Enter a number from 1 to (\d+)$/, bn: (n) => `1 থেকে ${n}-এর মধ্যে একটি সংখ্যা লিখুন` },
  {
    re: /^New code made for (.+)\. Print its new QR card: the old one no longer works\.$/,
    bn: (label) => `${label}-এর জন্য নতুন কোড তৈরি হয়েছে। এর নতুন QR কার্ড প্রিন্ট করুন: পুরনোটি আর কাজ করবে না।`,
  },

  // Staff
  {
    re: /^Account created for (.+)\. Give them their mobile number and this temporary password; they will choose their own password when they first log in\.$/,
    bn: (name) =>
      `${name}-এর অ্যাকাউন্ট তৈরি হয়েছে। তাঁকে তাঁর মোবাইল নম্বর ও এই অস্থায়ী পাসওয়ার্ড দিন; প্রথমবার লগ ইন করার সময় তিনি নিজের পাসওয়ার্ড বেছে নেবেন।`,
  },
  { re: /^(.+) can log in again\.$/, bn: (name) => `${name} আবার লগ ইন করতে পারবেন।` },
  { re: /^(.+) can no longer log in\.$/, bn: (name) => `${name} আর লগ ইন করতে পারবেন না।` },

  // Take payment
  { re: /^Payments must add up to ৳ (\d+(?:\.\d{2})?)$/, bn: (total) => `পেমেন্টের যোগফল ৳ ${total} হতে হবে` },
  { re: /^Already paid as bill #(\d+)$/, bn: (n) => `বিল #${n} হিসেবে আগেই পরিশোধ করা হয়েছে` },
  {
    re: /^This transaction ID was used on bill #(\d+)$/,
    bn: (n) => `এই ট্রানজ্যাকশন আইডি বিল #${n}-এ আগেই ব্যবহার করা হয়েছে`,
  },

  // Plan limits
  ...LIMIT_PATTERNS,
  {
    re: /^Your plan allows (\d+) AI menu imports? a month, and this month's are used up\. Add dishes by hand, or contact Servdeck support for more\.$/,
    bn: (n) => `আপনার প্ল্যানে মাসে ${n}টি AI মেনু ইমপোর্ট করা যায়, এবং এই মাসের ইমপোর্ট শেষ হয়ে গেছে। নিজে খাবার যোগ করুন, অথবা আরও পেতে Servdeck সাপোর্টের সাথে যোগাযোগ করুন।`,
  },
  {
    re: /^Your plan's photo storage \((\d+) MB\) is full\. Remove photos you no longer use, or contact Servdeck support for more\.$/,
    bn: (mb) => `আপনার প্ল্যানের ছবি রাখার জায়গা (${mb} MB) ভরে গেছে। যে ছবি আর ব্যবহার করেন না সেগুলো মুছে ফেলুন, অথবা আরও পেতে Servdeck সাপোর্টের সাথে যোগাযোগ করুন।`,
  },

  // Menu import review
  { re: /^Fix (\d+) lines? before adding the dishes to your menu\.$/, bn: (n) => `মেনুতে খাবার যোগ করার আগে ${n}টি লাইন ঠিক করুন।` },
  {
    re: /^One import can add up to (\d+) dishes\. Remove (\d+) or import the menu in parts\.$/,
    bn: (max, extra) => `একটি ইমপোর্টে সর্বোচ্চ ${max}টি খাবার যোগ করা যায়। ${extra}টি বাদ দিন, অথবা মেনু কয়েক ভাগে ইমপোর্ট করুন।`,
  },
  { re: /^Enter the price of (.+)$/, bn: (name) => `${ofName(name)} দাম লিখুন` },
  { re: /^Check the price of (.+)$/, bn: (name) => `${ofName(name)} দাম দেখে নিন` },
  {
    re: /^(.+) needs at least (\d+) options, or a lower minimum$/,
    bn: (name, n) => `${inName(name)} কমপক্ষে ${n}টি অপশন লাগবে, অথবা সর্বনিম্ন সংখ্যা কমান`,
  },
  { re: /^Pick where to add (.+)$/, bn: (name) => `${plainName(name)} কোথায় যোগ হবে তা বেছে নিন` },

  // A name just added: keep last, it matches any "Added <name>"
  { re: /^Added (.+)$/, bn: (name) => `${name} যোগ হয়েছে` },
]

export function translateMessage(lang: Lang, text: string): string {
  if (lang === 'en') return text
  if (Object.hasOwn(BN, text)) return BN[text]
  for (const pattern of PATTERNS) {
    const match = text.match(pattern.re)
    if (match) return pattern.bn(...match.slice(1))
  }
  return text
}
