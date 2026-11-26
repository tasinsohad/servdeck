import type { CustomerMenu, MenuItem } from '@/lib/menu/types'

export const biryani: MenuItem = {
  id: 'biryani',
  nameEn: 'Chicken Biryani',
  nameBn: 'চিকেন বিরিয়ানি',
  descriptionEn: '',
  descriptionBn: '',
  price: 25000,
  photoPath: null,
  available: true,
  groups: [
    {
      id: 'size',
      nameEn: 'Size',
      nameBn: 'সাইজ',
      minSelect: 1,
      maxSelect: 1,
      options: [
        { id: 'regular', nameEn: 'Regular', nameBn: '', priceDelta: 0 },
        { id: 'large', nameEn: 'Large', nameBn: 'বড়', priceDelta: 5000 },
      ],
    },
    {
      id: 'extras',
      nameEn: 'Extras',
      nameBn: '',
      minSelect: 0,
      maxSelect: 2,
      options: [
        { id: 'raita', nameEn: 'Raita', nameBn: '', priceDelta: 2000 },
        { id: 'egg', nameEn: 'Boiled egg', nameBn: '', priceDelta: 3000 },
        { id: 'salad', nameEn: 'Salad', nameBn: '', priceDelta: 0 },
      ],
    },
  ],
}

export const lassi: MenuItem = {
  id: 'lassi',
  nameEn: 'Mango Lassi',
  nameBn: '',
  descriptionEn: '',
  descriptionBn: '',
  price: 12000,
  photoPath: null,
  available: true,
  groups: [],
}

export const fishCurry: MenuItem = { ...lassi, id: 'fish', nameEn: 'Fish Curry', price: 18000, available: false }

export const menu: CustomerMenu = {
  table: { id: 'table-1', label: 'T1' },
  restaurant: { id: 'restaurant-1', name: 'Spice Garden', logoPath: null, orderingPaused: false },
  categories: [
    { id: 'mains', nameEn: 'Mains', nameBn: 'প্রধান খাবার', items: [biryani, fishCurry] },
    { id: 'drinks', nameEn: 'Drinks', nameBn: '', items: [lassi] },
  ],
}
