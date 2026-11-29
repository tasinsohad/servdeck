'use client'

import { createContext, useContext } from 'react'
import type { Lang } from '@/lib/i18n'
import { staffText, type StaffText } from '@/lib/i18n/staff'
import { translateMessage } from '@/lib/i18n/staff/messages'

// The staff screens' language. The layout passes only the language (dictionaries hold functions, which can't come
// from the server); outside a provider (the admin panel) every shared component stays English.
const StaffLangContext = createContext<Lang>('en')

export function StaffTextProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return (
    <StaffLangContext.Provider value={lang}>
      <div lang={lang} className="contents">
        {children}
      </div>
    </StaffLangContext.Provider>
  )
}

export function useStaffLang(): Lang {
  return useContext(StaffLangContext)
}

export function useT(): StaffText {
  return staffText(useContext(StaffLangContext))
}

/** Server messages (English) in this screen's language. Outside staff screens: unchanged. */
export function useMessage(): (text: string) => string {
  const lang = useStaffLang()
  return (text) => translateMessage(lang, text)
}
