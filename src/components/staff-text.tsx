'use client'

import { useContext } from 'react'
import { staffText, type StaffText } from '@/lib/i18n/staff'
import { StaffLangContext } from '@/components/staff-lang'

export { StaffTextProvider, useStaffLang, useMessage } from '@/components/staff-lang'

// The staff screens' texts. The layout passes only the language (dictionaries hold functions, which can't come from
// the server); outside a provider (the admin panel) every shared component stays English.
export function useT(): StaffText {
  return staffText(useContext(StaffLangContext))
}
