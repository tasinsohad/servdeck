import { staffEn, type StaffText } from './en'

/**
 * The staff screens' English when Bangla is not offered (src/lib/languages.ts): the same texts, without "in English"
 * and "in Bangla" in the labels or a mention of Bangla in the hints. Only the texts that differ are listed.
 */
export const staffEnOnly: StaffText = {
  ...staffEn,
  menu: {
    ...staffEn.menu,
    pageDescription: 'Customers see categories and dishes in this order.',
    nameInEnglish: 'Name',
    englishAndBangla: '',
    descriptionInEnglish: 'Description (optional)',
    groupNameEnN: (n: number) => `Option group ${n} name`,
    optionNameEnN: (m: number, n: number) => `Option ${m} of group ${n} name`,
    detailsHelp: 'Name, price and description.',
    groupNameEn: 'Group name',
    optionNameEn: 'Option name',
  },
  import: {
    ...staffEn.import,
    stepReadText: 'Dishes, prices and sizes.',
    categoryNameEn: 'Category name',
    nameEn: 'Name',
    descriptionEn: 'Description',
    groupNameEn: 'Group name',
    optionNameEn: 'Option name',
  },
}
