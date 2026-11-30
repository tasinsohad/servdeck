// The customer menu, exactly as public.get_menu_by_qr() returns it. Money is integer poisha.
// Bangla text may be '' (show the English text instead).

export type MenuOption = { id: string; nameEn: string; nameBn: string; priceDelta: number }

export type MenuOptionGroup = {
  id: string
  nameEn: string
  nameBn: string
  /** 0 = optional; ≥ 1 = required */
  minSelect: number
  /** 1 = single choice (radio buttons) */
  maxSelect: number
  options: MenuOption[]
}

export type MenuItem = {
  id: string
  nameEn: string
  nameBn: string
  descriptionEn: string
  descriptionBn: string
  price: number
  photoPath: string | null
  available: boolean
  groups: MenuOptionGroup[]
}

export type MenuCategory = { id: string; nameEn: string; nameBn: string; items: MenuItem[] }

export type CustomerMenu = {
  /** The table behind the QR code; null for the counter (takeaway) QR and the staff picker. */
  table: { id: string; label: string } | null
  restaurant: { id: string; name: string; logoPath: string | null; orderingPaused: boolean; defaultWaitMinutes?: number }
  categories: MenuCategory[]
}
